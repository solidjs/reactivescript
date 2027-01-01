import { assign, emit, fromPromise, setup, type SnapshotFrom } from "xstate";
import { applyPromo, fetchCart, placeOrder, removePromo, reorder, setQuantity, type Cart, type Line } from "./api.js";
import { messageOf } from "./format";

/**
 * The cart belongs to the whole app. Its changes are queued and sent to the server one at a time, because the
 * server may handle sent changes in another order. What the page shows is the server's last answer with the queued
 * changes applied on top; a declined change is dropped, so what it changed goes back.
 */

export type Op =
  | { seq: number; kind: "qty"; sku: string; name: string; price: number; change: 1 | -1 | "remove" }
  | { seq: number; kind: "promo"; code: string | null }
  | { seq: number; kind: "reorder"; orderId: number; lines: Line[] };

/** an error, and how many changes had been made when it was set */
export type Stamp = { message: string; after: number };

export type CartContext = {
  server: Cart | null;
  loadError: string | null;
  ops: Op[];
  seq: number;
  changeError: Stamp | null;
  promoError: Stamp | null;
  promoInput: string;
  order: { kind: "idle" } | { kind: "placed"; id: number; total: number };
  orderError: string | null;
};

export type CartEvent =
  | { type: "retry" }
  | { type: "promoInput"; value: string }
  | { type: "change"; sku: string; name: string; price: number; change: 1 | -1 | "remove" }
  | { type: "applyPromo" }
  | { type: "removePromo" }
  | { type: "reorder"; orderId: number; lines: Line[] }
  | { type: "placeOrder" };

/** sent to whoever listens, once a reorder is answered */
export type ReorderAnswered = { type: "reorderAnswered"; orderId: number; error: string | null };

export const EMPTY_CART: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

export function lineQty(lines: Line[], sku: string): number {
  return lines.find(l => l.sku === sku)?.qty ?? 0;
}

function withQty(lines: Line[], sku: string, name: string, price: number, qty: number): Line[] {
  if (qty === 0) return lines.filter(l => l.sku !== sku);
  if (!lines.some(l => l.sku === sku)) return [...lines, { sku, name, price, qty }];
  return lines.map(l => (l.sku === sku ? { ...l, qty } : l));
}

function applyOp(lines: Line[], op: Op): Line[] {
  switch (op.kind) {
    case "qty": {
      const qty = op.change === "remove" ? 0 : Math.max(0, lineQty(lines, op.sku) + op.change);
      return withQty(lines, op.sku, op.name, op.price, qty);
    }
    case "reorder":
      return op.lines.reduce((acc, l) => withQty(acc, l.sku, l.name, l.price, lineQty(acc, l.sku) + l.qty), lines);
    case "promo":
      return lines;
  }
}

export type Shown = {
  lines: Line[];
  pending: boolean;
  promo: { code: string; applied: boolean } | null;
  count: number;
};

/** the cart as the page shows it: the server's last answer with the queued changes applied */
export function shownCart(ctx: CartContext): Shown {
  let lines = ctx.server?.lines ?? [];
  let lastPromo: Extract<Op, { kind: "promo" }> | undefined;
  for (const op of ctx.ops) {
    lines = applyOp(lines, op);
    if (op.kind === "promo") lastPromo = op;
  }
  let promo: Shown["promo"] = ctx.server?.promo ? { code: ctx.server.promo, applied: true } : null;
  if (lastPromo) promo = lastPromo.code === null ? null : { code: lastPromo.code, applied: false };
  return {
    lines,
    pending: ctx.ops.length > 0,
    promo,
    count: lines.reduce((n, l) => n + l.qty, 0),
  };
}

function toOp(event: CartEvent, seq: number, promoInput: string): Op | null {
  switch (event.type) {
    case "change":
      return { seq, kind: "qty", sku: event.sku, name: event.name, price: event.price, change: event.change };
    case "applyPromo": {
      const code = promoInput.trim();
      return code === "" ? null : { seq, kind: "promo", code };
    }
    case "removePromo":
      return { seq, kind: "promo", code: null };
    case "reorder":
      return { seq, kind: "reorder", orderId: event.orderId, lines: event.lines };
    default:
      return null;
  }
}

/** the one request a queued change makes, from the server's answer before it */
function writeOp(op: Op, base: Cart | null): Promise<Cart> {
  switch (op.kind) {
    case "qty":
      return setQuantity(
        op.sku,
        op.change === "remove" ? 0 : Math.max(0, lineQty(base?.lines ?? [], op.sku) + op.change),
      );
    case "promo":
      return op.code === null ? removePromo() : applyPromo(op.code);
    case "reorder":
      return reorder(op.orderId);
  }
}

function headOrderId(ops: Op[]): number {
  const op = ops[0];
  return op && op.kind === "reorder" ? op.orderId : -1;
}

/** the server answered the head change: it is the server's cart now, and its error (if any) may go */
function accepted(ctx: CartContext, cart: Cart): Partial<CartContext> {
  const op = ctx.ops[0];
  const next: Partial<CartContext> = { server: cart, ops: ctx.ops.slice(1) };
  if (op.kind === "qty" && ctx.changeError && op.seq > ctx.changeError.after) next.changeError = null;
  if (op.kind === "promo") {
    if (ctx.promoError && op.seq > ctx.promoError.after) next.promoError = null;
    if (op.code !== null && ctx.promoInput.trim() === op.code) next.promoInput = "";
  }
  return next;
}

/** the server declined the head change: it is dropped, so what it changed goes back */
function declined(ctx: CartContext, message: string): Partial<CartContext> {
  const op = ctx.ops[0];
  const next: Partial<CartContext> = { ops: ctx.ops.slice(1) };
  if (op.kind === "qty") next.changeError = { message, after: ctx.seq };
  if (op.kind === "promo") next.promoError = { message, after: ctx.seq };
  return next;
}

export const cartMachine = setup({
  types: {
    context: {} as CartContext,
    events: {} as CartEvent,
    emitted: {} as ReorderAnswered,
  },
  actors: {
    loadCart: fromPromise<Cart>(() => fetchCart()),
    writeOp: fromPromise<Cart, { op: Op; base: Cart | null }>(({ input }) => writeOp(input.op, input.base)),
    placeOrderActor: fromPromise<{ id: number; total: number }>(() => placeOrder()),
  },
  guards: {
    hasOps: ({ context }) => context.ops.length > 0,
    canPlace: ({ context }) => (context.server?.lines.length ?? 0) > 0,
    canApply: ({ context }) => context.promoInput.trim() !== "",
    headIsReorder: ({ context }) => context.ops[0]?.kind === "reorder",
  },
  actions: {
    enqueue: assign(({ context, event }) => {
      const seq = context.seq + 1;
      const op = toOp(event, seq, context.promoInput);
      return op ? { ops: [...context.ops, op], seq } : {};
    }),
  },
}).createMachine({
  id: "cart",
  context: {
    server: null,
    loadError: null,
    ops: [],
    seq: 0,
    changeError: null,
    promoError: null,
    promoInput: "",
    order: { kind: "idle" },
    orderError: null,
  },
  initial: "loading",
  on: {
    promoInput: { actions: assign({ promoInput: ({ event }) => event.value }) },
  },
  states: {
    loading: {
      invoke: {
        src: "loadCart",
        onDone: { target: "ready", actions: assign({ server: ({ event }) => event.output, loadError: null }) },
        onError: { target: "failed", actions: assign({ loadError: ({ event }) => messageOf(event.error) }) },
      },
    },
    failed: {
      on: { retry: { target: "loading", actions: assign({ loadError: null }) } },
    },
    ready: {
      initial: "idle",
      states: {
        idle: {
          always: { guard: "hasOps", target: "writing" },
          on: {
            change: { target: "writing", actions: "enqueue" },
            applyPromo: { guard: "canApply", target: "writing", actions: "enqueue" },
            removePromo: { target: "writing", actions: "enqueue" },
            reorder: { target: "writing", actions: "enqueue" },
            placeOrder: { guard: "canPlace", target: "placing" },
          },
        },
        writing: {
          invoke: {
            src: "writeOp",
            input: ({ context }) => ({ op: context.ops[0], base: context.server }),
            onDone: [
              {
                guard: "headIsReorder",
                target: "idle",
                actions: [
                  emit(({ context }) => ({ type: "reorderAnswered" as const, orderId: headOrderId(context.ops), error: null })),
                  assign(({ context, event }) => accepted(context, event.output)),
                ],
              },
              { target: "idle", actions: assign(({ context, event }) => accepted(context, event.output)) },
            ],
            onError: [
              {
                guard: "headIsReorder",
                target: "idle",
                actions: [
                  emit(({ context, event }) => ({
                    type: "reorderAnswered" as const,
                    orderId: headOrderId(context.ops),
                    error: messageOf(event.error),
                  })),
                  assign(({ context, event }) => declined(context, messageOf(event.error))),
                ],
              },
              { target: "idle", actions: assign(({ context, event }) => declined(context, messageOf(event.error))) },
            ],
          },
          on: {
            change: { actions: "enqueue" },
            applyPromo: { guard: "canApply", actions: "enqueue" },
            removePromo: { actions: "enqueue" },
            reorder: { actions: "enqueue" },
          },
        },
        placing: {
          invoke: {
            src: "placeOrderActor",
            onDone: {
              target: "idle",
              actions: assign({
                server: () => EMPTY_CART,
                order: ({ event }) => ({ kind: "placed" as const, id: event.output.id, total: event.output.total }),
                orderError: null,
              }),
            },
            onError: {
              target: "idle",
              actions: assign({
                order: () => ({ kind: "idle" as const }),
                orderError: ({ event }) => messageOf(event.error),
              }),
            },
          },
        },
      },
    },
  },
});

export type CartSnapshot = SnapshotFrom<typeof cartMachine>;
export type CartStatus = "loading" | "failed" | "ready" | "placing";

/** where the cart is: while it is `loading` or `failed` nothing can change it */
export function cartStatus(s: CartSnapshot): CartStatus {
  if (s.matches("loading")) return "loading";
  if (s.matches("failed")) return "failed";
  if (s.matches({ ready: "placing" })) return "placing";
  return "ready";
}
