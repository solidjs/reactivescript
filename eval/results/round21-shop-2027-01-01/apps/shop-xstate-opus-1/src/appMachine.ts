import { assign, fromCallback, fromPromise, sendTo, setup, stopChild, type ActorRefFrom } from "xstate";
import {
  applyPromo,
  cancelOrder,
  fetchCart,
  placeOrder,
  removePromo,
  reorder,
  setQuantity,
  type Cart,
  type Order,
  type Product,
} from "./api.js";
import {
  countOf,
  EMPTY_CART,
  fromServer,
  quantityOf,
  viewCart,
  type Change,
  type ChangeDraft,
  type ServerCart,
} from "./cart";
import { messageOf } from "./format";
import { ordersMachine, type OrderRequest } from "./ordersMachine";
import { shopMachine } from "./shopMachine";

type ChangeAnswer =
  | { type: "change.accepted"; change: Change; cart: Cart }
  | { type: "change.declined"; change: Change; message: string };

type CancelAnswer =
  | { type: "cancel.accepted"; orderId: number }
  | { type: "cancel.declined"; orderId: number; message: string };

type Context = {
  cartError: string;
  server: ServerCart;
  /** changes the server has not answered, in the order they were made */
  pending: Change[];
  nextId: number;
  changeError: string | null;
  promoInput: string;
  promoError: string | null;
  placed: { id: number; total: number } | null;
  orderError: string | null;
  /** orders with a cancel in the air or accepted */
  cancelled: number[];
};

type Events =
  | { type: "open.shop" }
  | { type: "open.cart" }
  | { type: "open.orders" }
  | { type: "cart.retry" }
  | { type: "cart.add"; product: Product }
  | { type: "cart.step"; sku: string; by: 1 | -1 }
  | { type: "cart.remove"; sku: string }
  | { type: "promo.type"; text: string }
  | { type: "promo.apply" }
  | { type: "promo.remove" }
  | { type: "order.place" }
  | OrderRequest
  | ChangeAnswer
  | CancelAnswer;

function request(change: Change): Promise<Cart> {
  switch (change.kind) {
    case "quantity":
      return setQuantity(change.sku, change.qty);
    case "applyPromo":
      return applyPromo(change.code);
    case "removePromo":
      return removePromo();
    case "reorder":
      return reorder(change.orderId);
  }
}

const shown = (context: Context) => viewCart(context.server, context.pending);
const lineOf = (context: Context, sku: string) => shown(context).lines.find(l => l.sku === sku);
const without = (pending: Change[], change: Change) => pending.filter(c => c.id !== change.id);

/** The whole app: the open page, the cart with its unanswered changes, and the orders being cancelled. */
export const appMachine = setup({
  types: {
    context: {} as Context,
    events: {} as Events,
    children: {} as { shop: "shopMachine"; orders: "ordersMachine" },
  },
  actors: {
    shopMachine,
    ordersMachine,
    fetchCart: fromPromise<Cart>(() => fetchCart()),
    placeOrder: fromPromise<{ id: number; total: number }>(() => placeOrder()),
    sendChange: fromCallback<{ type: "none" }, Change>(({ input: change, sendBack }) => {
      const answer = (event: ChangeAnswer) => sendBack(event);
      request(change).then(
        cart => answer({ type: "change.accepted", change, cart }),
        error => answer({ type: "change.declined", change, message: messageOf(error) }),
      );
    }),
    sendCancel: fromCallback<{ type: "none" }, number>(({ input: orderId, sendBack }) => {
      const answer = (event: CancelAnswer) => sendBack(event);
      cancelOrder(orderId).then(
        () => answer({ type: "cancel.accepted", orderId }),
        error => answer({ type: "cancel.declined", orderId, message: messageOf(error) }),
      );
    }),
  },
  actions: {
    /** Shows the change and sends it. A new change also clears the error of an earlier declined one of its sort. */
    submit: assign(({ context, spawn }, draft: ChangeDraft) => {
      const change: Change = { ...draft, id: context.nextId };
      spawn("sendChange", { id: `change-${change.id}`, input: change });
      return {
        pending: [...context.pending, change],
        nextId: change.id + 1,
        changeError: change.kind === "quantity" ? null : context.changeError,
        promoError: change.kind === "applyPromo" || change.kind === "removePromo" ? null : context.promoError,
      };
    }),
  },
  guards: {
    hasPending: ({ context }) => context.pending.length > 0,
    needsRefresh: ({ context }) => context.pending.length === 0 && context.server.amounts === null,
    canPlaceOrder: ({ context }) => {
      const cart = shown(context);
      return cart.lines.length > 0 && cart.amounts !== null;
    },
  },
}).createMachine({
  id: "app",
  type: "parallel",
  context: {
    cartError: "",
    server: EMPTY_CART,
    pending: [],
    nextId: 1,
    changeError: null,
    promoInput: "",
    promoError: null,
    placed: null,
    orderError: null,
    cancelled: [],
  },
  states: {
    page: {
      initial: "shop",
      states: {
        shop: {
          invoke: { id: "shop", src: "shopMachine" },
          on: { "open.cart": "cart", "open.orders": "orders" },
        },
        cart: {
          on: { "open.shop": "shop", "open.orders": "orders" },
        },
        orders: {
          invoke: { id: "orders", src: "ordersMachine" },
          on: {
            "open.shop": "shop",
            "open.cart": "cart",
            "cancel.declined": {
              actions: sendTo("orders", ({ event }) => ({
                type: "action.declined" as const,
                kind: "cancel" as const,
                orderId: event.orderId,
                message: event.message,
              })),
            },
            "change.declined": {
              guard: ({ event }) => event.change.kind === "reorder",
              actions: sendTo("orders", ({ event }) => ({
                type: "action.declined" as const,
                kind: "reorder" as const,
                orderId: event.change.kind === "reorder" ? event.change.orderId : -1,
                message: event.message,
              })),
            },
          },
        },
      },
    },

    cart: {
      initial: "loading",
      on: { "promo.type": { actions: assign({ promoInput: ({ event }) => event.text }) } },
      states: {
        loading: {
          invoke: {
            src: "fetchCart",
            onDone: { target: "ready", actions: assign({ server: ({ event }) => fromServer(event.output) }) },
            onError: { target: "failed", actions: assign({ cartError: ({ event }) => messageOf(event.error) }) },
          },
        },
        failed: { on: { "cart.retry": "loading" } },
        ready: {
          initial: "open",
          states: {
            open: {
              initial: "settled",
              on: {
                "cart.add": {
                  guard: ({ context, event }) =>
                    quantityOf(shown(context).lines, event.product.sku) < event.product.stock,
                  actions: {
                    type: "submit",
                    params: ({ context, event: { product } }) => ({
                      kind: "quantity" as const,
                      sku: product.sku,
                      name: product.name,
                      price: product.price,
                      qty: quantityOf(shown(context).lines, product.sku) + 1,
                    }),
                  },
                },
                "cart.step": {
                  guard: ({ context, event }) => lineOf(context, event.sku) !== undefined,
                  actions: {
                    type: "submit",
                    params: ({ context, event }) => {
                      const line = lineOf(context, event.sku)!;
                      return { kind: "quantity" as const, ...line, qty: line.qty + event.by };
                    },
                  },
                },
                "cart.remove": {
                  guard: ({ context, event }) => lineOf(context, event.sku) !== undefined,
                  actions: {
                    type: "submit",
                    params: ({ context, event }) => ({
                      kind: "quantity" as const,
                      ...lineOf(context, event.sku)!,
                      qty: 0,
                    }),
                  },
                },
                "promo.apply": {
                  // a second click on a code being applied asks nothing new
                  guard: ({ context }) => {
                    const code = context.promoInput.trim();
                    const { promo } = shown(context);
                    return code !== "" && !(promo.state === "applying" && promo.code === code);
                  },
                  actions: {
                    type: "submit",
                    params: ({ context }) => ({ kind: "applyPromo" as const, code: context.promoInput.trim() }),
                  },
                },
                "promo.remove": {
                  guard: ({ context }) => shown(context).promo.state === "applied",
                  actions: { type: "submit", params: { kind: "removePromo" as const } },
                },
                "order.reorder": {
                  actions: {
                    type: "submit",
                    params: ({ event }) => ({
                      kind: "reorder" as const,
                      orderId: event.orderId,
                      lines: event.lines,
                    }),
                  },
                },
                "change.accepted": {
                  actions: [
                    assign(({ context, event: { change, cart } }) => ({
                      server: fromServer(cart),
                      pending: without(context.pending, change),
                      // a different code typed meanwhile stays
                      promoInput:
                        change.kind === "applyPromo" && context.promoInput.trim() === change.code
                          ? ""
                          : context.promoInput,
                    })),
                    stopChild(({ event }) => `change-${event.change.id}`),
                  ],
                },
                "change.declined": {
                  actions: [
                    assign(({ context, event: { change, message } }) => ({
                      pending: without(context.pending, change),
                      changeError: change.kind === "quantity" ? message : context.changeError,
                      promoError:
                        change.kind === "applyPromo" || change.kind === "removePromo" ? message : context.promoError,
                    })),
                    stopChild(({ event }) => `change-${event.change.id}`),
                  ],
                },
                "order.place": { guard: "canPlaceOrder", target: "placing" },
              },
              states: {
                settled: { always: { guard: "needsRefresh", target: "refreshing" } },
                // After an order the cart is empty, but only the server knows its amounts. Any change made
                // meanwhile drops this request, as that change's answer is the newer one.
                refreshing: {
                  always: { guard: "hasPending", target: "settled" },
                  invoke: {
                    src: "fetchCart",
                    onDone: { target: "settled", actions: assign({ server: ({ event }) => fromServer(event.output) }) },
                    onError: "refreshFailed",
                  },
                },
                refreshFailed: {
                  always: { guard: "hasPending", target: "settled" },
                  after: { 3000: "refreshing" },
                },
              },
            },
            placing: {
              entry: assign({ placed: null, orderError: null }),
              invoke: {
                src: "placeOrder",
                onDone: {
                  target: "open",
                  actions: [
                    // an orders page open by now may have asked its list before the order was placed
                    ({ context, event, self }) => {
                      const orders = self.getSnapshot().children.orders as ActorRefFrom<typeof ordersMachine> | undefined;
                      const order: Order = { ...event.output, items: countOf(context.server.lines), status: "placed" };
                      orders?.send({ type: "order.placed", order });
                    },
                    assign({ server: EMPTY_CART, placed: ({ event }) => event.output }),
                  ],
                },
                onError: {
                  target: "open",
                  actions: assign({ orderError: ({ event }) => messageOf(event.error) }),
                },
              },
            },
          },
        },
      },
    },

    // Cancels outlive the orders page, so that a list loaded before the answer still shows them.
    cancels: {
      on: {
        "order.cancel": {
          guard: ({ context, event }) => !context.cancelled.includes(event.orderId),
          actions: assign(({ context, event, spawn }) => {
            spawn("sendCancel", { id: `cancel-${event.orderId}`, input: event.orderId });
            return { cancelled: [...context.cancelled, event.orderId] };
          }),
        },
        "cancel.accepted": { actions: stopChild(({ event }) => `cancel-${event.orderId}`) },
        "cancel.declined": {
          actions: [
            assign({ cancelled: ({ context, event }) => context.cancelled.filter(id => id !== event.orderId) }),
            stopChild(({ event }) => `cancel-${event.orderId}`),
          ],
        },
      },
    },
  },
});

export type AppSend = ActorRefFrom<typeof appMachine>["send"];
