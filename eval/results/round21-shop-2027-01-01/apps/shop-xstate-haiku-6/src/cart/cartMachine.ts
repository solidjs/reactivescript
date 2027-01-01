import { assign, enqueueActions, fromPromise, sendParent, setup } from "xstate";
import { applyPromo, fetchCart, placeOrder, removePromo, reorder, setQuantity } from "../api";
import type { Cart, Line } from "../api";
import { messageOf } from "../messageOf";

/*
 * The app's cart, as one machine for the whole app.
 *
 * The server holds the cart and answers every change with the whole cart after it. The machine keeps the last answer
 * (`server`) and the changes still in the air (`writes`, in the order they were sent). What the screen shows is the
 * last answer with those changes applied on top (`viewOf`). Each change is its own child actor, so several can be
 * in the air at once; a declined change is dropped and the screen goes back to what the server last said.
 */

/** A change sent to the server. */
export type WriteOp =
  | { type: "setQuantity"; sku: string; name: string; price: number; qty: number }
  | { type: "applyPromo"; code: string }
  | { type: "removePromo" }
  | { type: "reorder"; orderId: number; lines: Line[] }
  | { type: "placeOrder" };

export type WriteOutput = Cart | { id: number; total: number };

export type Pending = { id: number; op: WriteOp };

/** An error that stays until a later change of its kind is accepted. `since` is the first write id made after it. */
export type Failure = { message: string; since: number };

export type OrderState = { status: "idle" } | { status: "placing" } | { status: "placed"; id: number; total: number };

export type CartContext = {
  server: Cart | null;
  loadError: string | null;
  writes: Pending[];
  nextId: number;
  promoDraft: string;
  changeError: Failure | null;
  promoError: Failure | null;
  order: OrderState;
  orderError: Failure | null;
};

export type ReorderDeclined = { type: "reorderDeclined"; orderId: number; message: string };

export type CartEvent =
  | { type: "retry" }
  | { type: "adjust"; sku: string; name: string; price: number; by: number }
  | { type: "remove"; sku: string; name: string; price: number }
  | { type: "promoDraft"; value: string }
  | { type: "applyPromo" }
  | { type: "removePromo" }
  | { type: "placeOrder" }
  | { type: "reorder"; orderId: number; lines: Line[] }
  | { type: "write.accepted"; id: number; op: WriteOp; output: WriteOutput }
  | { type: "write.declined"; id: number; op: WriteOp; message: string };

export const emptyCart: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

function runWrite(op: WriteOp): Promise<WriteOutput> {
  switch (op.type) {
    case "setQuantity":
      return setQuantity(op.sku, op.qty);
    case "applyPromo":
      return applyPromo(op.code);
    case "removePromo":
      return removePromo();
    case "reorder":
      return reorder(op.orderId);
    case "placeOrder":
      return placeOrder();
  }
}

/** One change in the air: it runs the request and reports the answer to the cart. */
export const writeMachine = setup({
  types: {
    input: {} as Pending,
    context: {} as Pending,
  },
  actors: {
    run: fromPromise<WriteOutput, WriteOp>(({ input }) => runWrite(input)),
  },
}).createMachine({
  context: ({ input }) => input,
  initial: "sending",
  states: {
    sending: {
      invoke: {
        src: "run",
        input: ({ context }) => context.op,
        onDone: {
          target: "finished",
          actions: sendParent(({ context, event }) => ({
            type: "write.accepted",
            id: context.id,
            op: context.op,
            output: event.output,
          })),
        },
        onError: {
          target: "finished",
          actions: sendParent(({ context, event }) => ({
            type: "write.declined",
            id: context.id,
            op: context.op,
            message: messageOf(event.error),
          })),
        },
      },
    },
    finished: { type: "final" },
  },
});

function qtyIn(lines: Line[], sku: string): number {
  return lines.find((l) => l.sku === sku)?.qty ?? 0;
}

/** Sets one line's quantity on a copy of `lines`: 0 takes the line out, a new product is added at the end. */
function setLineQty(lines: Line[], line: { sku: string; name: string; price: number }, qty: number): Line[] {
  if (qty <= 0) return lines.filter((l) => l.sku !== line.sku);
  if (!lines.some((l) => l.sku === line.sku)) {
    return [...lines, { sku: line.sku, name: line.name, price: line.price, qty }];
  }
  return lines.map((l) => (l.sku === line.sku ? { ...l, qty } : l));
}

export type View = {
  server: Cart;
  lines: Line[];
  promo: string | null;
  applying: string | null;
  pending: boolean;
  qtyOf: (sku: string) => number;
};

/** What the screen shows: the server's last cart with the changes still in the air applied on top. */
export function viewOf(ctx: CartContext): View | null {
  const server = ctx.server;
  if (server === null) return null;
  let lines = server.lines;
  let promo = server.promo;
  let applying: string | null = null;
  for (const { op } of ctx.writes) {
    switch (op.type) {
      case "setQuantity":
        lines = setLineQty(lines, op, op.qty);
        break;
      case "reorder":
        for (const l of op.lines) lines = setLineQty(lines, l, qtyIn(lines, l.sku) + l.qty);
        break;
      case "applyPromo":
        promo = op.code;
        applying = op.code;
        break;
      case "removePromo":
        promo = null;
        applying = null;
        break;
      case "placeOrder":
        break;
    }
  }
  const shown = lines;
  return {
    server,
    lines: shown,
    promo,
    applying,
    pending: ctx.writes.length > 0,
    qtyOf: (sku) => qtyIn(shown, sku),
  };
}

const notPlacing = ({ context }: { context: CartContext }) => context.order.status !== "placing";

const canApply = ({ context }: { context: CartContext }) =>
  notPlacing({ context }) && context.promoDraft.trim() !== "";

const canPlace = ({ context }: { context: CartContext }) => {
  const view = viewOf(context);
  return notPlacing({ context }) && view !== null && view.lines.length > 0 && !view.pending;
};

function clearIfAfter(failure: Failure | null, id: number): Failure | null {
  return failure !== null && id >= failure.since ? null : failure;
}

function accepted(context: CartContext, event: Extract<CartEvent, { type: "write.accepted" }>): Partial<CartContext> {
  const writes = context.writes.filter((w) => w.id !== event.id);
  const { id, op, output } = event;
  switch (op.type) {
    case "setQuantity":
      return { writes, server: output as Cart, changeError: clearIfAfter(context.changeError, id) };
    case "reorder":
      return { writes, server: output as Cart };
    case "applyPromo":
      return {
        writes,
        server: output as Cart,
        promoDraft: context.promoDraft.trim() === op.code ? "" : context.promoDraft,
        promoError: clearIfAfter(context.promoError, id),
      };
    case "removePromo":
      return { writes, server: output as Cart, promoError: clearIfAfter(context.promoError, id) };
    case "placeOrder": {
      const placed = output as { id: number; total: number };
      return {
        writes,
        server: emptyCart,
        order: { status: "placed", id: placed.id, total: placed.total },
        orderError: clearIfAfter(context.orderError, id),
      };
    }
  }
}

function declined(context: CartContext, event: Extract<CartEvent, { type: "write.declined" }>): Partial<CartContext> {
  const writes = context.writes.filter((w) => w.id !== event.id);
  const failure: Failure = { message: event.message, since: context.nextId };
  switch (event.op.type) {
    case "setQuantity":
      return { writes, changeError: failure };
    case "applyPromo":
    case "removePromo":
      return { writes, promoError: failure };
    case "placeOrder":
      return { writes, order: { status: "idle" }, orderError: failure };
    case "reorder":
      return { writes };
  }
}

export const cartMachine = setup({
  types: {
    context: {} as CartContext,
    events: {} as CartEvent,
    emitted: {} as ReorderDeclined,
  },
  actors: {
    fetchCart: fromPromise<Cart>(() => fetchCart()),
    writeMachine,
  },
}).createMachine({
  id: "cart",
  context: {
    server: null,
    loadError: null,
    writes: [],
    nextId: 1,
    promoDraft: "",
    changeError: null,
    promoError: null,
    order: { status: "idle" },
    orderError: null,
  },
  initial: "loading",
  on: {
    "write.accepted": {
      actions: assign(({ context, event }) => accepted(context, event)),
    },
    "write.declined": {
      actions: enqueueActions(({ context, event, enqueue }) => {
        enqueue.assign(declined(context, event));
        if (event.op.type === "reorder") {
          enqueue.emit({ type: "reorderDeclined", orderId: event.op.orderId, message: event.message });
        }
      }),
    },
  },
  states: {
    loading: {
      invoke: {
        src: "fetchCart",
        onDone: {
          target: "ready",
          actions: assign({ server: ({ event }) => event.output, loadError: null }),
        },
        onError: {
          target: "failed",
          actions: assign({ loadError: ({ event }) => messageOf(event.error) }),
        },
      },
    },
    failed: {
      on: { retry: { target: "loading" } },
    },
    ready: {
      on: {
        adjust: {
          guard: notPlacing,
          actions: enqueueActions(({ context, event, enqueue }) => {
            const shown = viewOf(context)?.qtyOf(event.sku) ?? 0;
            const op: WriteOp = {
              type: "setQuantity",
              sku: event.sku,
              name: event.name,
              price: event.price,
              qty: Math.max(0, shown + event.by),
            };
            const id = context.nextId;
            enqueue.assign({ writes: [...context.writes, { id, op }], nextId: id + 1 });
            enqueue.spawnChild("writeMachine", { id: `write-${id}`, input: { id, op } });
          }),
        },
        remove: {
          guard: notPlacing,
          actions: enqueueActions(({ context, event, enqueue }) => {
            const op: WriteOp = { type: "setQuantity", sku: event.sku, name: event.name, price: event.price, qty: 0 };
            const id = context.nextId;
            enqueue.assign({ writes: [...context.writes, { id, op }], nextId: id + 1 });
            enqueue.spawnChild("writeMachine", { id: `write-${id}`, input: { id, op } });
          }),
        },
        promoDraft: {
          actions: assign({ promoDraft: ({ event }) => event.value }),
        },
        applyPromo: {
          guard: canApply,
          actions: enqueueActions(({ context, enqueue }) => {
            const op: WriteOp = { type: "applyPromo", code: context.promoDraft.trim() };
            const id = context.nextId;
            enqueue.assign({ writes: [...context.writes, { id, op }], nextId: id + 1 });
            enqueue.spawnChild("writeMachine", { id: `write-${id}`, input: { id, op } });
          }),
        },
        removePromo: {
          guard: notPlacing,
          actions: enqueueActions(({ context, enqueue }) => {
            const op: WriteOp = { type: "removePromo" };
            const id = context.nextId;
            enqueue.assign({ writes: [...context.writes, { id, op }], nextId: id + 1 });
            enqueue.spawnChild("writeMachine", { id: `write-${id}`, input: { id, op } });
          }),
        },
        placeOrder: {
          guard: canPlace,
          actions: enqueueActions(({ context, enqueue }) => {
            const op: WriteOp = { type: "placeOrder" };
            const id = context.nextId;
            enqueue.assign({
              writes: [...context.writes, { id, op }],
              nextId: id + 1,
              order: { status: "placing" },
            });
            enqueue.spawnChild("writeMachine", { id: `write-${id}`, input: { id, op } });
          }),
        },
        reorder: {
          guard: notPlacing,
          actions: enqueueActions(({ context, event, enqueue }) => {
            const op: WriteOp = { type: "reorder", orderId: event.orderId, lines: event.lines };
            const id = context.nextId;
            enqueue.assign({ writes: [...context.writes, { id, op }], nextId: id + 1 });
            enqueue.spawnChild("writeMachine", { id: `write-${id}`, input: { id, op } });
          }),
        },
      },
    },
  },
});
