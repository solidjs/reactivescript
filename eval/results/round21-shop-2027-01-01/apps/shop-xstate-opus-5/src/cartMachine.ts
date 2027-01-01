import { assign, emit, enqueueActions, fromCallback, fromPromise, setup, type ActorRefFrom, type SnapshotFrom } from "xstate";
import { applyPromo, fetchCart, placeOrder, removePromo, reorder, setQuantity, type Cart, type Line } from "./api.js";
import { EMPTY_CART, quantityOf, shownLines, type Change, type Item } from "./cart";
import { messageOf } from "./format";

type Answer =
  | { type: "change.accepted"; change: Change; cart: Cart }
  | { type: "change.declined"; change: Change; message: string };

type CartEvent =
  | Answer
  | { type: "cart.retry" }
  /** `by` is relative to the quantity as shown; `max` is the product's stock, where known */
  | { type: "quantity.step"; item: Item; by: 1 | -1; max?: number }
  | { type: "line.remove"; item: Item }
  | { type: "promo.type"; text: string }
  | { type: "promo.apply" }
  | { type: "promo.remove" }
  | { type: "order.place" }
  | { type: "order.again"; orderId: number; lines: Line[] };

type CartContext = {
  /** the server's last answer */
  server: Cart;
  /** changes the server has not answered, in the order they were made */
  pending: Change[];
  nextId: number;
  loadError: string | null;
  changeError: string | null;
  promoInput: string;
  promoError: string | null;
  orderError: string | null;
  placed: { id: number; total: number } | null;
};

type NewChange = Change extends infer C ? (C extends Change ? Omit<C, "id"> : never) : never;

function request(change: Change): Promise<Cart> {
  switch (change.kind) {
    case "quantity":
      return setQuantity(change.item.sku, change.qty);
    case "applyPromo":
      return applyPromo(change.code);
    case "removePromo":
      return removePromo();
    case "reorder":
      return reorder(change.orderId);
  }
}

/** The change an event asks for, worked out from the cart as shown at that moment; null when there is none to make. */
function changeFor(context: CartContext, event: CartEvent): NewChange | null {
  const lines = shownLines(context.server, context.pending);
  switch (event.type) {
    case "quantity.step": {
      const shown = quantityOf(lines, event.item.sku);
      const qty = shown + event.by;
      if (qty < 0 || (event.max !== undefined && qty > event.max)) return null;
      return { kind: "quantity", item: event.item, qty };
    }
    case "line.remove":
      return quantityOf(lines, event.item.sku) > 0 ? { kind: "quantity", item: event.item, qty: 0 } : null;
    case "promo.apply": {
      const code = context.promoInput.trim();
      return code ? { kind: "applyPromo", code } : null;
    }
    case "promo.remove":
      return { kind: "removePromo" };
    case "order.again":
      return { kind: "reorder", orderId: event.orderId, lines: event.lines };
    default:
      return null;
  }
}

const without = (pending: Change[], change: Change) => pending.filter(c => c.id !== change.id);

export const cartMachine = setup({
  types: {
    context: {} as CartContext,
    events: {} as CartEvent,
    emitted: {} as { type: "reorder.declined"; orderId: number; message: string },
  },
  actors: {
    fetchCart: fromPromise(() => fetchCart()),
    placeOrder: fromPromise(() => placeOrder()),
    // Changes overlap, so each is an actor of its own that reports its answer as an event.
    sendChange: fromCallback<{ type: "none" }, Change>(({ input: change, sendBack }) => {
      const answer = (event: Answer) => sendBack(event);
      request(change).then(
        cart => answer({ type: "change.accepted", change, cart }),
        (error: unknown) => answer({ type: "change.declined", change, message: messageOf(error) }),
      );
    }),
  },
  guards: {
    canPlace: ({ context }) => context.pending.length === 0 && context.server.lines.length > 0,
  },
  actions: {
    makeChange: enqueueActions(({ context, event, enqueue }) => {
      const wanted = changeFor(context, event);
      if (!wanted) return;
      const change: Change = { ...wanted, id: `change-${context.nextId}` };
      enqueue.assign({
        nextId: context.nextId + 1,
        pending: [...context.pending, change],
        // An error lasts until a later change of its kind. Changes already in the air leave it alone.
        changeError: change.kind === "quantity" ? null : context.changeError,
        promoError: change.kind === "applyPromo" || change.kind === "removePromo" ? null : context.promoError,
      });
      enqueue.spawnChild("sendChange", { id: change.id, input: change });
    }),
  },
}).createMachine({
  id: "cart",
  context: {
    server: EMPTY_CART,
    pending: [],
    nextId: 0,
    loadError: null,
    changeError: null,
    promoInput: "",
    promoError: null,
    orderError: null,
    placed: null,
  },
  initial: "loading",
  on: {
    "promo.type": { actions: assign({ promoInput: ({ event }) => event.text }) },
  },
  states: {
    loading: {
      invoke: {
        src: "fetchCart",
        onDone: { target: "ready", actions: assign({ server: ({ event }) => event.output }) },
        onError: { target: "failed", actions: assign({ loadError: ({ event }) => messageOf(event.error) }) },
      },
    },
    failed: {
      on: { "cart.retry": "loading" },
    },
    ready: {
      initial: "open",
      on: {
        // Answers arrive in the order the server handled the changes, so the latest one is the server's cart.
        "change.accepted": {
          actions: [
            assign(({ context, event: { change, cart } }) => ({
              server: cart,
              pending: without(context.pending, change),
              promoInput:
                change.kind === "applyPromo" && context.promoInput.trim() === change.code ? "" : context.promoInput,
            })),
            enqueueActions(({ event, enqueue }) => enqueue.stopChild(event.change.id)),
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
            enqueueActions(({ event: { change, message }, enqueue }) => {
              enqueue.stopChild(change.id);
              if (change.kind === "reorder") {
                enqueue(emit({ type: "reorder.declined", orderId: change.orderId, message }));
              }
            }),
          ],
        },
      },
      states: {
        open: {
          on: {
            "quantity.step": { actions: "makeChange" },
            "line.remove": { actions: "makeChange" },
            "promo.apply": { actions: "makeChange" },
            "promo.remove": { actions: "makeChange" },
            "order.again": { actions: "makeChange" },
            "order.place": {
              guard: "canPlace",
              target: "placing",
              actions: assign({ orderError: null, placed: null }),
            },
          },
        },
        // Nothing can change the cart here: `open` alone takes changes.
        placing: {
          invoke: {
            src: "placeOrder",
            onDone: { target: "open", actions: assign({ server: EMPTY_CART, placed: ({ event }) => event.output }) },
            onError: { target: "open", actions: assign({ orderError: ({ event }) => messageOf(event.error) }) },
          },
        },
      },
    },
  },
});

export type CartRef = ActorRefFrom<typeof cartMachine>;

/** whether the cart takes changes now: it has loaded and is not being ordered */
export const canChange = (cart: SnapshotFrom<typeof cartMachine>) => cart.matches({ ready: "open" });
