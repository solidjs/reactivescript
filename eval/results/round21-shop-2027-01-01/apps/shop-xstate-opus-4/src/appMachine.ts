import { assign, emit, fromCallback, fromPromise, setup, stopChild } from "xstate";
import * as api from "./api.js";
import type { Cart, Line, Product } from "./api.js";
import { EMPTY_CART, messageOf, quantityOf, showCart } from "./cart";
import type { Change, Edit } from "./cart";

export type Tab = "shop" | "cart" | "orders";

/** `before`: requests with this id or a later one were made after the decline. */
type Declined = { message: string; before: number };

type Context = {
  tab: Tab;
  /** the server's last answer */
  cart: Cart;
  /** false after an order, until the server has told the emptied cart's amounts */
  amountsKnown: boolean;
  loadError: string;
  changes: Change[];
  nextId: number;
  changeError: Declined | null;
  promoError: Declined | null;
  promoInput: string;
  orderError: string | null;
  placedOrder: { id: number; total: number } | null;
  selectedOrder: number | null;
  /** orders whose cancelling is unanswered or accepted; kept here so that they outlive the orders page */
  cancelling: number[];
  cancelled: number[];
  cancelError: Declined | null;
  reorderError: Declined | null;
};

type EditEvent =
  | { type: "cart.add"; product: Product }
  | { type: "cart.step"; sku: string; by: 1 | -1 }
  | { type: "cart.remove"; sku: string }
  | { type: "promo.apply" }
  | { type: "promo.remove" }
  | { type: "order.reorder"; id: number; lines: Line[] };

type Event =
  | EditEvent
  | { type: "change.accepted"; change: Change; cart: Cart }
  | { type: "change.declined"; change: Change; message: string }
  | { type: "cart.retry" }
  | { type: "promo.type"; value: string }
  | { type: "tab.open"; tab: Tab }
  | { type: "order.place" }
  | { type: "order.select"; id: number }
  | { type: "order.cancel"; id: number }
  | { type: "cancel.accepted"; id: number; request: number }
  | { type: "cancel.declined"; id: number; request: number; message: string };

/** The change an event asks for, worked out from the cart as shown; null when there is nothing to change. */
function editFor(context: Context, event: EditEvent): Edit | null {
  const { lines, promo } = showCart(context.cart, context.changes);
  switch (event.type) {
    case "cart.add": {
      const qty = quantityOf(lines, event.product.sku) + 1;
      return qty > event.product.stock ? null : { kind: "quantity", item: event.product, qty };
    }
    case "cart.step":
    case "cart.remove": {
      const line = lines.find(l => l.sku === event.sku);
      return line ? { kind: "quantity", item: line, qty: event.type === "cart.step" ? line.qty + event.by : 0 } : null;
    }
    case "promo.apply": {
      const code = context.promoInput.trim();
      return code ? { kind: "applyPromo", code } : null;
    }
    case "promo.remove":
      return promo.status === "applied" ? { kind: "removePromo" } : null;
    case "order.reorder":
      return { kind: "reorder", orderId: event.id, lines: event.lines };
  }
}

function request(change: Change): Promise<Cart> {
  switch (change.kind) {
    case "quantity": return api.setQuantity(change.item.sku, change.qty);
    case "applyPromo": return api.applyPromo(change.code);
    case "removePromo": return api.removePromo();
    case "reorder": return api.reorder(change.orderId);
  }
}

/** An accepted request clears an error only if it was made after that error's decline. */
const clearedBy = (error: Declined | null, id: number) => (error && id >= error.before ? null : error);

function accept(context: Context, change: Change, cart: Cart): Partial<Context> {
  const next: Partial<Context> = { cart, amountsKnown: true, changes: context.changes.filter(c => c.id !== change.id) };
  switch (change.kind) {
    case "quantity":
      return { ...next, changeError: clearedBy(context.changeError, change.id) };
    case "applyPromo":
      return {
        ...next,
        promoError: clearedBy(context.promoError, change.id),
        promoInput: context.promoInput.trim() === change.code ? "" : context.promoInput,
      };
    case "removePromo":
      return { ...next, promoError: clearedBy(context.promoError, change.id) };
    case "reorder":
      return { ...next, reorderError: clearedBy(context.reorderError, change.id) };
  }
}

function decline(context: Context, change: Change, message: string): Partial<Context> {
  const changes = context.changes.filter(c => c.id !== change.id);
  const error = { message, before: context.nextId };
  switch (change.kind) {
    case "quantity": return { changes, changeError: error };
    case "applyPromo":
    case "removePromo": return { changes, promoError: error };
    case "reorder": return context.selectedOrder === change.orderId ? { changes, reorderError: error } : { changes };
  }
}

const machineSetup = setup({
  types: {
    context: {} as Context,
    events: {} as Event,
    emitted: {} as { type: "orderPlaced" },
  },
  actors: {
    fetchCart: fromPromise(() => api.fetchCart()),
    placeOrder: fromPromise(() => api.placeOrder()),
    sendChange: fromCallback<Event, Change>(({ input: change, sendBack }) => {
      request(change).then(
        cart => sendBack({ type: "change.accepted", change, cart }),
        (error: unknown) => sendBack({ type: "change.declined", change, message: messageOf(error) }),
      );
    }),
    sendCancel: fromCallback<Event, { id: number; request: number }>(({ input, sendBack }) => {
      api.cancelOrder(input.id).then(
        () => sendBack({ type: "cancel.accepted", ...input }),
        (error: unknown) => sendBack({ type: "cancel.declined", ...input, message: messageOf(error) }),
      );
    }),
  },
  guards: {
    amountsKnown: ({ context }) => context.amountsKnown,
    canPlaceOrder: ({ context }) => context.amountsKnown && context.changes.length === 0 && context.cart.lines.length > 0,
  },
  delays: { resyncRetry: 3000 },
});

const makeChange = {
  guard: ({ context, event }: { context: Context; event: EditEvent }) => editFor(context, event) !== null,
  actions: machineSetup.assign(({ context, event, spawn }) => {
    const edit = editFor(context, event as EditEvent);
    if (!edit) return {};
    const change: Change = { id: context.nextId, ...edit };
    spawn("sendChange", { id: `change-${change.id}`, input: change });
    return { changes: [...context.changes, change], nextId: context.nextId + 1 };
  }),
};

/** The whole app's state: the cart and its changes, the open page, and the order actions that outlive their page. */
export const appMachine = machineSetup.createMachine({
  id: "app",
  context: {
    tab: "shop",
    cart: EMPTY_CART,
    amountsKnown: false,
    loadError: "",
    changes: [],
    nextId: 1,
    changeError: null,
    promoError: null,
    promoInput: "",
    orderError: null,
    placedOrder: null,
    selectedOrder: null,
    cancelling: [],
    cancelled: [],
    cancelError: null,
    reorderError: null,
  },
  initial: "loading",
  on: {
    "tab.open": {
      guard: ({ context, event }) => context.tab !== event.tab,
      actions: assign({ tab: ({ event }) => event.tab, selectedOrder: null, cancelError: null, reorderError: null }),
    },
    "promo.type": { actions: assign({ promoInput: ({ event }) => event.value }) },
    "order.select": {
      guard: ({ context, event }) => context.selectedOrder !== event.id,
      actions: assign({ selectedOrder: ({ event }) => event.id, cancelError: null, reorderError: null }),
    },
    "order.cancel": {
      guard: ({ context, event }) => !context.cancelling.includes(event.id) && !context.cancelled.includes(event.id),
      actions: assign(({ context, event, spawn }) => {
        const request = context.nextId;
        spawn("sendCancel", { id: `cancel-${request}`, input: { id: event.id, request } });
        return { cancelling: [...context.cancelling, event.id], nextId: request + 1 };
      }),
    },
    "cancel.accepted": {
      actions: [
        assign(({ context, event }) => ({
          cancelling: context.cancelling.filter(id => id !== event.id),
          cancelled: [...context.cancelled, event.id],
          cancelError: clearedBy(context.cancelError, event.request),
        })),
        stopChild(({ event }) => `cancel-${event.request}`),
      ],
    },
    "cancel.declined": {
      actions: [
        assign(({ context, event }) => ({
          cancelling: context.cancelling.filter(id => id !== event.id),
          cancelError: context.selectedOrder === event.id
            ? { message: event.message, before: context.nextId }
            : context.cancelError,
        })),
        stopChild(({ event }) => `cancel-${event.request}`),
      ],
    },
  },
  states: {
    loading: {
      invoke: {
        src: "fetchCart",
        onDone: { target: "ready", actions: assign({ cart: ({ event }) => event.output, amountsKnown: true }) },
        onError: { target: "failed", actions: assign({ loadError: ({ event }) => messageOf(event.error) }) },
      },
    },
    failed: { on: { "cart.retry": "loading" } },
    ready: {
      initial: "open",
      on: {
        "change.accepted": {
          actions: [
            assign(({ context, event }) => accept(context, event.change, event.cart)),
            stopChild(({ event }) => `change-${event.change.id}`),
          ],
        },
        "change.declined": {
          actions: [
            assign(({ context, event }) => decline(context, event.change, event.message)),
            stopChild(({ event }) => `change-${event.change.id}`),
          ],
        },
      },
      states: {
        open: {
          on: {
            "cart.add": makeChange,
            "cart.step": makeChange,
            "cart.remove": makeChange,
            "promo.apply": makeChange,
            "promo.remove": makeChange,
            "order.reorder": makeChange,
            "order.place": { guard: "canPlaceOrder", target: "placing" },
          },
          initial: "settled",
          states: {
            settled: {},
            // After an order the cart is known to be empty but its amounts are the server's to say:
            // ask for them, unless the answer to a later change brings them first.
            resyncing: {
              always: { guard: "amountsKnown", target: "settled" },
              invoke: {
                src: "fetchCart",
                onDone: { target: "settled", actions: assign({ cart: ({ event }) => event.output, amountsKnown: true }) },
                onError: "resyncFailed",
              },
            },
            resyncFailed: {
              always: { guard: "amountsKnown", target: "settled" },
              after: { resyncRetry: "resyncing" },
            },
          },
        },
        placing: {
          entry: assign({ placedOrder: null }),
          invoke: {
            src: "placeOrder",
            onDone: {
              target: "open.resyncing",
              actions: [
                assign({
                  cart: EMPTY_CART,
                  amountsKnown: false,
                  placedOrder: ({ event }) => event.output,
                  orderError: null,
                }),
                emit({ type: "orderPlaced" }),
              ],
            },
            onError: { target: "open", actions: assign({ orderError: ({ event }) => messageOf(event.error) }) },
          },
        },
      },
    },
  },
});
