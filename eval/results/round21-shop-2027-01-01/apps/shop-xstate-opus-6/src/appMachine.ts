import { assign, enqueueActions, fromCallback, fromPromise, raise, sendTo, setup, type EventObject } from "xstate";
import { applyPromo, cancelOrder, fetchCart, placeOrder, removePromo, reorder, setQuantity, type Cart } from "./api.js";
import { afterAccepted, afterAnswer, messageOf, shownCart, toChange, type Change, type ChangeRequest, type Decline } from "./cart";
import { ordersMachine } from "./ordersMachine";
import { shopMachine } from "./shopMachine";

type Cancel = { id: number; order: number };

type AppEvent =
  | { type: "page.shop" }
  | { type: "page.cart" }
  | { type: "page.orders" }
  | { type: "cart.retry" }
  | { type: "cart.change"; request: ChangeRequest }
  | { type: "change.accepted"; change: Change; cart: Cart }
  | { type: "change.declined"; change: Change; message: string }
  | { type: "promo.type"; code: string }
  | { type: "order.place" }
  | { type: "order.placed" }
  | { type: "order.cancel"; order: number }
  | { type: "cancel.accepted"; cancel: Cancel }
  | { type: "cancel.declined"; cancel: Cancel; message: string };

type AppContext = {
  /** the cart as the server last answered it */
  server: Cart;
  /** unanswered changes, in the order they were made */
  pending: Change[];
  /** numbers changes and cancels in the order they were made */
  lastId: number;
  loadError: string;
  changeError: Decline | null;
  promoError: Decline | null;
  promoInput: string;
  placed: { id: number; total: number } | null;
  orderError: string | null;
  /** orders cancelled from here; kept because a list asked before the cancel can arrive after it */
  cancels: Record<number, "pending" | "accepted">;
};

const EMPTY: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

function request(change: Change): Promise<Cart> {
  switch (change.kind) {
    case "quantity":
      return setQuantity(change.line.sku, change.line.qty);
    case "applyPromo":
      return applyPromo(change.code);
    case "removePromo":
      return removePromo();
    case "reorder":
      return reorder(change.order);
  }
}

/** The whole app: which page is open, and the cart, which every page shares. */
export const appMachine = setup({
  types: {
    context: {} as AppContext,
    events: {} as AppEvent,
    children: {} as { shop: "shopPage"; orders: "ordersPage" },
    tags: {} as "editable" | "unpriced",
  },
  actors: {
    shopPage: shopMachine,
    ordersPage: ordersMachine,
    loadCart: fromPromise<Cart>(() => fetchCart()),
    placeOrder: fromPromise<{ id: number; total: number }>(() => placeOrder()),
    // one actor per change, so any number can be in the air and each answer names its change
    sendChange: fromCallback<EventObject, Change, EventObject>(({ input: change, sendBack }) => {
      request(change).then(
        cart => sendBack({ type: "change.accepted", change, cart }),
        (error: unknown) => sendBack({ type: "change.declined", change, message: messageOf(error) }),
      );
    }),
    sendCancel: fromCallback<EventObject, Cancel, EventObject>(({ input: cancel, sendBack }) => {
      cancelOrder(cancel.order).then(
        () => sendBack({ type: "cancel.accepted", cancel }),
        (error: unknown) => sendBack({ type: "cancel.declined", cancel, message: messageOf(error) }),
      );
    }),
  },
  delays: { refreshRetry: 3000 },
}).createMachine({
  id: "app",
  type: "parallel",
  context: {
    server: EMPTY,
    pending: [],
    lastId: 0,
    loadError: "",
    changeError: null,
    promoError: null,
    promoInput: "",
    placed: null,
    orderError: null,
    cancels: {},
  },
  on: {
    "promo.type": { actions: assign({ promoInput: ({ event }) => event.code }) },
    "order.cancel": {
      guard: ({ context, event }) => !context.cancels[event.order],
      actions: enqueueActions(({ context, event, enqueue }) => {
        const cancel = { id: context.lastId + 1, order: event.order };
        enqueue.assign({ lastId: cancel.id, cancels: { ...context.cancels, [cancel.order]: "pending" } });
        enqueue.spawnChild("sendCancel", { id: `cancel-${cancel.id}`, input: cancel });
      }),
    },
  },
  states: {
    page: {
      initial: "shop",
      states: {
        shop: {
          invoke: { id: "shop", src: "shopPage" },
          on: { "page.cart": "cart", "page.orders": "orders" },
        },
        cart: { on: { "page.shop": "shop", "page.orders": "orders" } },
        orders: {
          invoke: { id: "orders", src: "ordersPage" },
          on: {
            "page.shop": "shop",
            "page.cart": "cart",
            "order.placed": { actions: sendTo("orders", { type: "refresh" }) },
            "change.accepted": {
              actions: enqueueActions(({ context, event: { change }, enqueue }) => {
                if (change.kind !== "reorder") return;
                const { id, order } = change;
                enqueue.sendTo("orders", { type: "answered", kind: "reorder", order, id, lastId: context.lastId, message: null });
              }),
            },
            "change.declined": {
              actions: enqueueActions(({ context, event: { change, message }, enqueue }) => {
                if (change.kind !== "reorder") return;
                const { id, order } = change;
                enqueue.sendTo("orders", { type: "answered", kind: "reorder", order, id, lastId: context.lastId, message });
              }),
            },
            "cancel.accepted": {
              actions: sendTo("orders", ({ context, event }) => ({
                type: "answered", kind: "cancel", ...event.cancel, lastId: context.lastId, message: null,
              })),
            },
            "cancel.declined": {
              actions: sendTo("orders", ({ context, event }) => ({
                type: "answered", kind: "cancel", ...event.cancel, lastId: context.lastId, message: event.message,
              })),
            },
          },
        },
      },
    },
    cancels: {
      on: {
        "cancel.accepted": {
          actions: enqueueActions(({ context, event: { cancel }, enqueue }) => {
            enqueue.assign({ cancels: { ...context.cancels, [cancel.order]: "accepted" } });
            enqueue.stopChild(`cancel-${cancel.id}`);
          }),
        },
        "cancel.declined": {
          actions: enqueueActions(({ context, event: { cancel }, enqueue }) => {
            const cancels = { ...context.cancels };
            delete cancels[cancel.order];
            enqueue.assign({ cancels });
            enqueue.stopChild(`cancel-${cancel.id}`);
          }),
        },
      },
    },
    cart: {
      initial: "loading",
      states: {
        loading: {
          invoke: {
            src: "loadCart",
            onDone: { target: "open", actions: assign({ server: ({ event }) => event.output }) },
            onError: { target: "failed", actions: assign({ loadError: ({ event }) => messageOf(event.error) }) },
          },
        },
        failed: { on: { "cart.retry": "loading" } },
        open: {
          tags: "editable",
          initial: "priced",
          on: {
            "cart.change": {
              actions: enqueueActions(({ context, event, enqueue }) => {
                const shown = shownCart(context.server, context.pending);
                const change = toChange(event.request, context.lastId + 1, shown);
                if (!change) return;
                enqueue.assign({ lastId: change.id, pending: [...context.pending, change] });
                enqueue.spawnChild("sendChange", { id: `change-${change.id}`, input: change });
              }),
            },
            // answers come in the order the server handled the changes, so the last one is the cart it has
            "change.accepted": {
              target: ".priced",
              actions: enqueueActions(({ context, event: { change, cart }, enqueue }) => {
                enqueue.assign({ server: cart, pending: afterAccepted(context.pending, change) });
                if (change.kind === "quantity") {
                  enqueue.assign({ changeError: afterAnswer(context.changeError, change.id) });
                } else if (change.kind !== "reorder") {
                  enqueue.assign({ promoError: afterAnswer(context.promoError, change.id) });
                }
                if (change.kind === "applyPromo" && context.promoInput.trim() === change.code) {
                  enqueue.assign({ promoInput: "" });
                }
                enqueue.stopChild(`change-${change.id}`);
              }),
            },
            "change.declined": {
              actions: enqueueActions(({ context, event: { change, message }, enqueue }) => {
                const decline = { message, after: context.lastId };
                enqueue.assign({ pending: context.pending.filter(c => c.id !== change.id) });
                if (change.kind === "quantity") enqueue.assign({ changeError: decline });
                else if (change.kind !== "reorder") enqueue.assign({ promoError: decline });
                enqueue.stopChild(`change-${change.id}`);
              }),
            },
          },
          states: {
            priced: {
              id: "priced",
              on: {
                "order.place": {
                  guard: ({ context }) => context.pending.length === 0 && context.server.lines.length > 0,
                  target: "#placing",
                },
              },
            },
            // After an order the cart is known to be empty, but its amounts are the server's to say. The next
            // accepted change says them too, and ends this.
            repricing: {
              tags: "unpriced",
              initial: "asking",
              states: {
                asking: {
                  invoke: {
                    src: "loadCart",
                    onDone: { target: "#priced", actions: assign({ server: ({ event }) => event.output }) },
                    onError: "waiting",
                  },
                },
                waiting: { after: { refreshRetry: "asking" } },
              },
            },
          },
        },
        placing: {
          id: "placing",
          entry: assign({ placed: null, orderError: null }),
          invoke: {
            src: "placeOrder",
            onDone: {
              target: "open.repricing",
              actions: [assign({ server: EMPTY, placed: ({ event }) => event.output }), raise({ type: "order.placed" })],
            },
            onError: { target: "open", actions: assign({ orderError: ({ event }) => messageOf(event.error) }) },
          },
        },
      },
    },
  },
});
