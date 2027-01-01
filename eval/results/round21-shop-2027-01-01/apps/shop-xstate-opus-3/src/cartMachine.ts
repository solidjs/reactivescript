import { type ActorRefFrom, type SnapshotFrom, assign, enqueueActions, fromCallback, fromPromise, setup } from "xstate";
import { type Cart, type Line, type Product, applyPromo, fetchCart, placeOrder, removePromo, reorder, setQuantity } from "./api.js";
import { type Failure, afterAnswer } from "./failure";
import { messageOf } from "./format";
import type { ActionRequest } from "./orderAction";

/** What the user asks for; quantities are relative to the cart as shown. */
type Intent =
  | { kind: "add"; product: Product }
  | { kind: "plus" | "minus" | "remove"; sku: string }
  | { kind: "applyPromo" }
  | { kind: "removePromo" }
  | { kind: "reorder"; lines: Line[]; request: ActionRequest };

/** What the server is asked to do. */
type Change =
  | { kind: "quantity"; line: Line }
  | { kind: "applyPromo"; code: string }
  | { kind: "removePromo" }
  | { kind: "reorder"; lines: Line[]; request: ActionRequest };

type PendingChange = { id: number; change: Change };
type Answer =
  | { type: "change.accepted"; id: number; cart: Cart }
  | { type: "change.declined"; id: number; message: string };

type Context = {
  /** the cart in the server's latest answer */
  server: Cart;
  /** changes the server has not answered, in the order they were made */
  pending: PendingChange[];
  lastId: number;
  loadError: string;
  changeError: Failure;
  promoError: Failure;
  promoInput: string;
  placed: { id: number; total: number } | null;
  orderError: string | null;
};

const EMPTY: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

function withQuantity(lines: Line[], line: Line): Line[] {
  if (line.qty <= 0) return lines.filter(l => l.sku !== line.sku);
  if (!lines.some(l => l.sku === line.sku)) return [...lines, line];
  return lines.map(l => (l.sku === line.sku ? { ...l, qty: line.qty } : l));
}

const quantityOf = (lines: Line[], sku: string) => lines.find(l => l.sku === sku)?.qty ?? 0;

/** The lines as shown: the server's, with every unanswered change on top. */
function shownLines({ server, pending }: Context): Line[] {
  return pending.reduce((lines, { change }) => {
    if (change.kind === "quantity") return withQuantity(lines, change.line);
    if (change.kind === "reorder")
      return change.lines.reduce((ls, l) => withQuantity(ls, { ...l, qty: quantityOf(ls, l.sku) + l.qty }), lines);
    return lines;
  }, server.lines);
}

type Promo = { state: "none" } | { state: "applying" | "applied"; code: string };

function shownPromo({ server, pending }: Context): Promo {
  const last = pending.map(p => p.change).filter(c => c.kind === "applyPromo" || c.kind === "removePromo").at(-1);
  if (last?.kind === "applyPromo") return { state: "applying", code: last.code };
  if (last || server.promo === null) return { state: "none" };
  return { state: "applied", code: server.promo };
}

/** The request an intent comes to for the cart as shown, or null when it asks for nothing. */
function toChange(context: Context, intent: Intent): Change | null {
  switch (intent.kind) {
    case "add": {
      const { sku, name, price, stock } = intent.product;
      const qty = quantityOf(shownLines(context), sku);
      return qty < stock ? { kind: "quantity", line: { sku, name, price, qty: qty + 1 } } : null;
    }
    case "plus":
    case "minus":
    case "remove": {
      const line = shownLines(context).find(l => l.sku === intent.sku);
      if (!line) return null;
      const qty = intent.kind === "remove" ? 0 : line.qty + (intent.kind === "plus" ? 1 : -1);
      return { kind: "quantity", line: { ...line, qty } };
    }
    case "applyPromo": {
      const code = context.promoInput.trim();
      return code ? { kind: "applyPromo", code } : null;
    }
    case "removePromo":
      return shownPromo(context).state === "applied" ? intent : null;
    case "reorder":
      return intent;
  }
}

function request(change: Change): Promise<Cart> {
  switch (change.kind) {
    case "quantity": return setQuantity(change.line.sku, change.line.qty);
    case "applyPromo": return applyPromo(change.code);
    case "removePromo": return removePromo();
    case "reorder": return reorder(change.request.orderId);
  }
}

const actorId = (id: number) => `change-${id}`;

export const cartMachine = setup({
  types: {
    context: {} as Context,
    events: {} as
      | { type: "retry" }
      | { type: "change"; intent: Intent }
      | { type: "promo.typed"; value: string }
      | { type: "order.place" }
      | Answer,
  },
  actors: {
    fetchCart: fromPromise(() => fetchCart()),
    placeOrder: fromPromise(() => placeOrder()),
    /** One request for a change. Several can be in the air at once; each reports its own answer. */
    sendChange: fromCallback<{ type: "none" }, PendingChange>(({ input: { id, change }, sendBack }) => {
      const answer = (event: Answer) => sendBack(event);
      request(change).then(
        cart => answer({ type: "change.accepted", id, cart }),
        (error: unknown) => answer({ type: "change.declined", id, message: messageOf(error) }),
      );
    }),
  },
  guards: {
    canPlaceOrder: ({ context }) => context.pending.length === 0 && context.server.lines.length > 0,
  },
  delays: { refreshRetry: 3000 },
}).createMachine({
  id: "cart",
  context: {
    server: EMPTY, pending: [], lastId: 0, loadError: "", changeError: null, promoError: null,
    promoInput: "", placed: null, orderError: null,
  },
  on: { "promo.typed": { actions: assign({ promoInput: ({ event }) => event.value }) } },
  initial: "loading",
  states: {
    loading: {
      invoke: {
        src: "fetchCart",
        onDone: { target: "editable", actions: assign({ server: ({ event }) => event.output }) },
        onError: { target: "failed", actions: assign({ loadError: ({ event }) => messageOf(event.error) }) },
      },
    },
    failed: { on: { retry: "loading" } },
    editable: {
      on: {
        change: {
          guard: ({ context, event }) => toChange(context, event.intent) !== null,
          actions: enqueueActions(({ context, event, enqueue }) => {
            const change = toChange(context, event.intent);
            if (!change) return;
            const pending = { id: context.lastId + 1, change };
            enqueue.assign({ lastId: pending.id, pending: [...context.pending, pending] });
            enqueue.spawnChild("sendChange", { id: actorId(pending.id), input: pending });
          }),
        },
        "change.accepted": {
          target: ".synced",
          actions: enqueueActions(({ context, event: { id, cart }, enqueue }) => {
            const change = context.pending.find(p => p.id === id)?.change;
            enqueue.stopChild(actorId(id));
            // Answers arrive in the order the server handled the changes, so the latest one is the cart it holds.
            enqueue.assign({ server: cart, pending: context.pending.filter(p => p.id !== id) });
            if (change?.kind === "quantity") enqueue.assign({ changeError: afterAnswer(context.changeError, id) });
            if (change?.kind === "applyPromo" || change?.kind === "removePromo")
              enqueue.assign({ promoError: afterAnswer(context.promoError, id) });
            if (change?.kind === "applyPromo" && context.promoInput.trim() === change.code) enqueue.assign({ promoInput: "" });
            if (change?.kind === "reorder") {
              const { replyTo, ...made } = change.request;
              enqueue.sendTo(replyTo, { type: "action.answered", ...made, error: null });
            }
          }),
        },
        "change.declined": {
          actions: enqueueActions(({ context, event: { id, message }, enqueue }) => {
            const change = context.pending.find(p => p.id === id)?.change;
            const failure = { message, at: context.lastId };
            enqueue.stopChild(actorId(id));
            enqueue.assign({ pending: context.pending.filter(p => p.id !== id) });
            if (change?.kind === "quantity") enqueue.assign({ changeError: failure });
            if (change?.kind === "applyPromo" || change?.kind === "removePromo") enqueue.assign({ promoError: failure });
            if (change?.kind === "reorder") {
              const { replyTo, ...made } = change.request;
              enqueue.sendTo(replyTo, { type: "action.answered", ...made, error: message });
            }
          }),
        },
      },
      initial: "synced",
      states: {
        /** `server` is the server's cart, amounts included */
        synced: { on: { "order.place": { guard: "canPlaceOrder", target: "#cart.placing" } } },
        /** after an order the cart is known to be empty, but its amounts are the server's to say */
        stale: {
          initial: "fetching",
          states: {
            fetching: {
              invoke: {
                src: "fetchCart",
                onDone: { target: "#cart.editable.synced", actions: assign({ server: ({ event }) => event.output }) },
                onError: "waiting",
              },
            },
            waiting: { after: { refreshRetry: "fetching" } },
          },
        },
      },
    },
    placing: {
      entry: assign({ placed: null, orderError: null }),
      invoke: {
        src: "placeOrder",
        onDone: { target: "editable.stale", actions: assign({ server: EMPTY, placed: ({ event }) => event.output }) },
        onError: { target: "editable", actions: assign({ orderError: ({ event }) => messageOf(event.error) }) },
      },
    },
  },
});

export type CartRef = ActorRefFrom<typeof cartMachine>;

/** The cart as every page shows it. */
export function cartView(snapshot: SnapshotFrom<typeof cartMachine>) {
  const { context } = snapshot;
  const lines = shownLines(context);
  const updating = context.pending.length > 0 || snapshot.matches({ editable: "stale" });
  return {
    loaded: snapshot.matches("editable") || snapshot.matches("placing"),
    failed: snapshot.matches("failed"),
    editable: snapshot.matches("editable"),
    placing: snapshot.matches("placing"),
    canPlaceOrder: snapshot.can({ type: "order.place" }),
    lines,
    count: lines.reduce((n, l) => n + l.qty, 0),
    quantityOf: (sku: string) => quantityOf(lines, sku),
    promo: shownPromo(context),
    amounts: context.server,
    updating,
    loadError: context.loadError,
    changeError: context.changeError,
    promoError: context.promoError,
    promoInput: context.promoInput,
    placed: context.placed,
    orderError: context.orderError,
  };
}
