import { assign, fromCallback, fromPromise, raise, setup, spawnChild, stopChild } from "xstate";
import { applyPromo, cancelOrder, fetchCart, placeOrder, removePromo, reorder, setQuantity } from "./api.js";
import type { Cart } from "./api.js";
import { EMPTY_CART, shownCart, toRequest } from "./cart";
import type { Change, Write } from "./cart";
import { messageOf } from "./format";

/** `before` is the id the next request would have had at the decline: requests from it on were made after it. */
type Declined = { message: string; before: number };
type Cancel = { id: number; orderId: number };
type Errors = Record<"change" | "promo" | "cancel" | "reorder", Declined | null>;

type Context = {
  /** the server's latest answer; null until the cart has loaded */
  cart: Cart | null;
  cartError: string | null;
  /** cart changes the server hasn't answered, in the order they were made */
  writes: Write[];
  nextId: number;
  errors: Errors;
  promoDraft: string;
  placed: { id: number; total: number } | null;
  orderError: string | null;
  selectedOrder: number | null;
  /** cancellations the server hasn't answered */
  cancels: Cancel[];
  /** orders the server has cancelled: a list asked before that may still call them placed */
  cancelled: number[];
};

export type Page = "shop" | "cart" | "orders";

type Event =
  | { type: "page.open"; page: Page }
  | { type: "cart.retry" }
  | { type: "cart.change"; change: Change }
  | { type: "cart.resync" }
  | { type: "write.accepted"; write: Write; cart: Cart }
  | { type: "write.declined"; write: Write; message: string }
  | { type: "promo.type"; text: string }
  | { type: "order.place" }
  | { type: "order.select"; orderId: number }
  | { type: "order.cancel"; orderId: number }
  | { type: "cancel.accepted"; cancel: Cancel }
  | { type: "cancel.declined"; cancel: Cancel; message: string };

function request(write: Write): Promise<Cart> {
  switch (write.kind) {
    case "quantity":
      return setQuantity(write.item.sku, write.qty);
    case "applyPromo":
      return applyPromo(write.code);
    case "removePromo":
      return removePromo();
    case "reorder":
      return reorder(write.orderId);
  }
}

/** An accepted or declined request takes away the errors from before it was made. */
function settle(errors: Errors, kinds: (keyof Errors)[], requestId: number): Errors {
  const next = { ...errors };
  for (const kind of kinds) {
    const error = next[kind];
    if (error && requestId >= error.before) next[kind] = null;
  }
  return next;
}

const DETAIL_ERRORS: (keyof Errors)[] = ["cancel", "reorder"];

function errorKinds(write: Write): { own: keyof Errors; clears: (keyof Errors)[] } {
  switch (write.kind) {
    case "quantity":
      return { own: "change", clears: ["change"] };
    case "applyPromo":
    case "removePromo":
      return { own: "promo", clears: ["promo"] };
    case "reorder":
      return { own: "reorder", clears: DETAIL_ERRORS };
  }
}

const requestFor = (context: Context, change: Change) =>
  context.cart && toRequest(shownCart(context.cart, context.writes), change);

/** What belongs to the whole app: the open page, the cart with its unanswered changes, and the orders' cancellations. */
export const appMachine = setup({
  types: { context: {} as Context, events: {} as Event },
  actors: {
    loadCart: fromPromise(() => fetchCart()),
    placeOrder: fromPromise(() => placeOrder()),
    sendWrite: fromCallback<Event, Write>(({ input: write, sendBack }) => {
      request(write).then(
        (cart) => sendBack({ type: "write.accepted", write, cart }),
        (error: unknown) => sendBack({ type: "write.declined", write, message: messageOf(error) }),
      );
    }),
    sendCancel: fromCallback<Event, Cancel>(({ input: cancel, sendBack }) => {
      cancelOrder(cancel.orderId).then(
        () => sendBack({ type: "cancel.accepted", cancel }),
        (error: unknown) => sendBack({ type: "cancel.declined", cancel, message: messageOf(error) }),
      );
    }),
  },
  delays: { resyncRetry: 3000 },
}).createMachine({
  id: "app",
  type: "parallel",
  context: {
    cart: null,
    cartError: null,
    writes: [],
    nextId: 0,
    errors: { change: null, promo: null, cancel: null, reorder: null },
    promoDraft: "",
    placed: null,
    orderError: null,
    selectedOrder: null,
    cancels: [],
    cancelled: [],
  },
  on: {
    "promo.type": { actions: assign({ promoDraft: ({ event }) => event.text }) },
    "cancel.accepted": {
      actions: [
        stopChild(({ event }) => `cancel-${event.cancel.id}`),
        assign(({ context, event: { cancel } }) => ({
          cancels: context.cancels.filter(({ id }) => id !== cancel.id),
          cancelled: [...context.cancelled, cancel.orderId],
          errors: settle(context.errors, DETAIL_ERRORS, cancel.id),
        })),
      ],
    },
    "cancel.declined": {
      actions: [
        stopChild(({ event }) => `cancel-${event.cancel.id}`),
        assign(({ context, event: { cancel, message } }) => ({
          cancels: context.cancels.filter(({ id }) => id !== cancel.id),
          errors:
            context.selectedOrder === cancel.orderId
              ? { ...settle(context.errors, DETAIL_ERRORS, cancel.id), cancel: { message, before: context.nextId } }
              : context.errors,
        })),
      ],
    },
  },
  states: {
    page: {
      initial: "shop",
      on: {
        "page.open": [
          { guard: ({ event }) => event.page === "shop", target: ".shop" },
          { guard: ({ event }) => event.page === "cart", target: ".cart" },
          { target: ".orders" },
        ],
      },
      states: {
        shop: {},
        cart: {},
        orders: {
          exit: assign(({ context }) => ({
            selectedOrder: null,
            errors: { ...context.errors, cancel: null, reorder: null },
          })),
          on: {
            // already here: the page stays as it is
            "page.open": { guard: ({ event }) => event.page === "orders" },
            "order.select": {
              guard: ({ context, event }) => event.orderId !== context.selectedOrder,
              actions: assign({
                selectedOrder: ({ event }) => event.orderId,
                errors: ({ context }) => ({ ...context.errors, cancel: null, reorder: null }),
              }),
            },
            "order.cancel": {
              guard: ({ context, event }) =>
                !context.cancelled.includes(event.orderId) &&
                !context.cancels.some(({ orderId }) => orderId === event.orderId),
              actions: [
                assign(({ context, event }) => ({
                  cancels: [...context.cancels, { id: context.nextId, orderId: event.orderId }],
                  nextId: context.nextId + 1,
                })),
                spawnChild("sendCancel", {
                  id: ({ context }) => `cancel-${context.cancels.at(-1)!.id}`,
                  input: ({ context }) => context.cancels.at(-1)!,
                }),
              ],
            },
          },
        },
      },
    },

    cart: {
      initial: "loading",
      states: {
        loading: {
          invoke: {
            src: "loadCart",
            onDone: { target: "ready", actions: assign({ cart: ({ event }) => event.output }) },
            onError: { target: "failed", actions: assign({ cartError: ({ event }) => messageOf(event.error) }) },
          },
        },
        failed: {
          on: { "cart.retry": "loading" },
        },
        ready: {
          initial: "open",
          on: {
            "write.accepted": {
              actions: [
                stopChild(({ event }) => `write-${event.write.id}`),
                assign(({ context, event: { write, cart } }) => ({
                  cart,
                  writes: context.writes.filter(({ id }) => id !== write.id),
                  errors: settle(context.errors, errorKinds(write).clears, write.id),
                  promoDraft:
                    write.kind === "applyPromo" && context.promoDraft.trim() === write.code ? "" : context.promoDraft,
                })),
              ],
            },
            "write.declined": {
              actions: [
                stopChild(({ event }) => `write-${event.write.id}`),
                assign(({ context, event: { write, message } }) => {
                  const { own, clears } = errorKinds(write);
                  // an order's error never shows beside another order
                  const shows = write.kind !== "reorder" || write.orderId === context.selectedOrder;
                  return {
                    writes: context.writes.filter(({ id }) => id !== write.id),
                    errors: shows
                      ? { ...settle(context.errors, clears, write.id), [own]: { message, before: context.nextId } }
                      : context.errors,
                  };
                }),
              ],
            },
          },
          states: {
            open: {
              on: {
                "cart.change": {
                  guard: ({ context, event }) => requestFor(context, event.change) !== null,
                  actions: [
                    assign(({ context, event }) => ({
                      writes: [...context.writes, { ...requestFor(context, event.change)!, id: context.nextId }],
                      nextId: context.nextId + 1,
                    })),
                    spawnChild("sendWrite", {
                      id: ({ context }) => `write-${context.writes.at(-1)!.id}`,
                      input: ({ context }) => context.writes.at(-1)!,
                    }),
                  ],
                },
                "order.place": {
                  // nothing unanswered: while `sync` is stale the cart has no lines
                  guard: ({ context }) => context.writes.length === 0 && !!context.cart?.lines.length,
                  target: "placing",
                },
              },
            },
            placing: {
              entry: assign({ placed: null, orderError: null }),
              invoke: {
                src: "placeOrder",
                onDone: {
                  target: "open",
                  actions: [assign({ cart: EMPTY_CART, placed: ({ event }) => event.output }), raise({ type: "cart.resync" })],
                },
                onError: { target: "open", actions: assign({ orderError: ({ event }) => messageOf(event.error) }) },
              },
            },
          },
        },
      },
    },

    // An order's answer doesn't carry the emptied cart's amounts, so they are asked for. Any change's answer is newer.
    sync: {
      initial: "current",
      on: { "write.accepted": ".current", "cart.resync": ".asking" },
      states: {
        current: {},
        asking: {
          tags: "stale",
          invoke: {
            src: "loadCart",
            onDone: { target: "current", actions: assign({ cart: ({ event }) => event.output }) },
            onError: "waiting",
          },
        },
        waiting: {
          tags: "stale",
          after: { resyncRetry: "asking" },
        },
      },
    },
  },
});
