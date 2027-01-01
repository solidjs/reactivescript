// The cart, app-wide. It holds the server's last answer (`base`) and the writes still waiting for the server (`ops`).
// What the screen shows is `base` with those writes applied in order. The writes go to the server one at a time, in
// the order they were made, so the server never sees them out of order. Every answer is the whole cart after the write.
import { assign, emit, fromPromise, setup } from "xstate";
import { applyPromo, fetchCart, placeOrder, removePromo, reorder, setQuantity } from "./api.js";
import type { Cart, Line } from "./api.js";
import { messageOf, requestOp } from "./request";

export type LineRef = { sku: string; name: string; price: number };

export type Change =
  | { kind: "set"; sku: string; name: string; price: number; qty: number }
  | { kind: "reorder"; orderId: number; lines: Line[] }
  | { kind: "promo"; code: string | null };

export type Op = { seq: number; change: Change; started: boolean };
type Failure = { message: string; after: number };

export type CartCtx = {
  base: Cart | null;
  loadError: string | null;
  ops: Op[];
  made: number;                     // how many writes have been made so far (the sequence number of the last one)
  changeError: Failure | null;      // a declined quantity change; `after` is the sequence number at the decline
  promoError: Failure | null;
  orderError: string | null;
  lastOrder: { id: number; total: number } | null;
  promoDraft: string;               // what is typed into the promo input
};

type Answered = {
  type: "answered";
  seq: number;
  ok: boolean;
  tag: { orderId: number } | null;
  value?: unknown;
  message?: string;
};

/** each write's answer, for the pages that show errors of their own (a reorder is shown on the orders page) */
export type Settled = {
  type: "settled";
  orderId: number | null;
  ok: boolean;
  message: string | null;
};

type CartEv =
  | { type: "RETRY" }
  | { type: "ADJUST"; line: LineRef; by: number }
  | { type: "REMOVE"; line: LineRef }
  | { type: "PROMO_DRAFT"; value: string }
  | { type: "APPLY_PROMO" }
  | { type: "REMOVE_PROMO" }
  | { type: "PLACE_ORDER" }
  | { type: "REORDER"; orderId: number; lines: Line[] }
  | Answered;

export const EMPTY_CART: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

function setLine(lines: Line[], line: LineRef, qty: number): Line[] {
  if (qty === 0) return lines.filter((l) => l.sku !== line.sku);
  if (!lines.some((l) => l.sku === line.sku)) return [...lines, { sku: line.sku, name: line.name, price: line.price, qty }];
  return lines.map((l) => (l.sku === line.sku ? { ...l, qty } : l));
}

function applyChange(lines: Line[], change: Change): Line[] {
  switch (change.kind) {
    case "set":
      return setLine(lines, change, change.qty);
    case "reorder":
      return change.lines.reduce(
        (acc, l) => setLine(acc, l, (acc.find((x) => x.sku === l.sku)?.qty ?? 0) + l.qty),
        lines,
      );
    case "promo":
      return lines;
  }
}

function runOf(change: Change): () => Promise<unknown> {
  switch (change.kind) {
    case "set":
      return () => setQuantity(change.sku, change.qty);
    case "reorder":
      return () => reorder(change.orderId);
    case "promo":
      return change.code === null ? () => removePromo() : () => applyPromo(change.code as string);
  }
}

function push(ctx: CartCtx, change: Change): CartCtx {
  const seq = ctx.made + 1;
  return { ...ctx, made: seq, ops: [...ctx.ops, { seq, change, started: false }] };
}

function shownQty(ctx: CartCtx, sku: string): number {
  if (!ctx.base) return 0;
  return shownLines(ctx).find((l) => l.sku === sku)?.qty ?? 0;
}

function shownLines(ctx: CartCtx): Line[] {
  return ctx.base ? ctx.ops.reduce((lines, op) => applyChange(lines, op.change), ctx.base.lines) : [];
}

/** the last promo write still waiting for the server, if any: its code, or null for a removal */
function pendingPromo(ops: Op[]): { code: string | null } | null {
  let found: { code: string | null } | null = null;
  for (const op of ops) if (op.change.kind === "promo") found = { code: op.change.code };
  return found;
}

/** what the cart page and the shop page show, from the context. Null until the cart has loaded. */
export function shownCart(ctx: CartCtx) {
  if (!ctx.base) return null;
  const lines = shownLines(ctx);
  const pending = pendingPromo(ctx.ops);
  const applyingCode = pending?.code ?? null;
  return {
    base: ctx.base,
    lines,
    updating: ctx.ops.length > 0,
    promoText: pending ? (applyingCode === null ? "no promo" : `applying ${applyingCode}…`) : ctx.base.promo ? `promo ${ctx.base.promo}` : "no promo",
    promoApplied: pending === null && ctx.base.promo !== null,
    showDiscount: ctx.base.promo !== null || applyingCode !== null,
    count: lines.reduce((n, l) => n + l.qty, 0),
  };
}

function settle(ctx: CartCtx, ev: Answered): CartCtx {
  const op = ctx.ops.find((o) => o.seq === ev.seq);
  if (!op) return ctx;
  const next: CartCtx = { ...ctx, ops: ctx.ops.filter((o) => o.seq !== ev.seq) };
  const message = ev.message ?? "";
  switch (op.change.kind) {
    case "set":
      if (ev.ok) {
        next.base = ev.value as Cart;
        if (ctx.changeError && op.seq > ctx.changeError.after) next.changeError = null;
      } else {
        next.changeError = { message, after: ctx.made };
      }
      break;
    case "promo":
      if (ev.ok) {
        next.base = ev.value as Cart;
        if (op.change.code !== null && ctx.promoDraft.trim() === op.change.code) next.promoDraft = "";
        if (ctx.promoError && op.seq > ctx.promoError.after) next.promoError = null;
      } else {
        next.promoError = { message, after: ctx.made };
      }
      break;
    case "reorder":
      if (ev.ok) next.base = ev.value as Cart;
      break;
  }
  return next;
}

function settledOf(ev: Answered): Settled {
  return {
    type: "settled",
    orderId: ev.tag?.orderId ?? null,
    ok: ev.ok,
    message: ev.ok ? null : (ev.message ?? ""),
  };
}

export const cartMachine = setup({
  types: {
    context: {} as CartCtx,
    events: {} as CartEv,
    emitted: {} as Settled,
  },
  actors: {
    loadCart: fromPromise<Cart>(() => fetchCart()),
    placeOrderCall: fromPromise<{ id: number; total: number }>(() => placeOrder()),
    requestOp,
  },
  guards: {
    headIdle: ({ context }) => context.ops.length > 0 && !context.ops[0].started,
    canPlace: ({ context }) => context.base !== null && context.base.lines.length > 0 && context.ops.length === 0,
  },
}).createMachine({
  id: "cart",
  initial: "loading",
  context: {
    base: null,
    loadError: null,
    ops: [],
    made: 0,
    changeError: null,
    promoError: null,
    orderError: null,
    lastOrder: null,
    promoDraft: "",
  },
  on: {
    PROMO_DRAFT: { actions: assign({ promoDraft: ({ event }) => event.value }) },
    answered: {
      actions: [
        emit(({ event }) => settledOf(event)),
        assign(({ context, event }) => settle(context, event)),
      ],
    },
  },
  states: {
    loading: {
      invoke: {
        src: "loadCart",
        onDone: { target: "ready", actions: assign({ base: ({ event }) => event.output }) },
        onError: { target: "failed", actions: assign({ loadError: ({ event }) => messageOf(event.error) }) },
      },
    },
    failed: {
      on: { RETRY: { target: "loading", actions: assign({ loadError: null }) } },
    },
    ready: {
      // Start the first waiting write when nothing is in the air: one request at a time, in order.
      always: {
        guard: "headIdle",
        actions: assign(({ context, spawn }) => {
          const head = context.ops[0];
          spawn("requestOp", {
            id: `op-${head.seq}`,
            input: {
              seq: head.seq,
              run: runOf(head.change),
              tag: head.change.kind === "reorder" ? { orderId: head.change.orderId } : null,
            },
          });
          return { ops: context.ops.map((op, i) => (i === 0 ? { ...op, started: true } : op)) };
        }),
      },
      on: {
        ADJUST: {
          actions: assign(({ context, event }) =>
            push(context, {
              kind: "set",
              sku: event.line.sku,
              name: event.line.name,
              price: event.line.price,
              qty: Math.max(0, shownQty(context, event.line.sku) + event.by),
            }),
          ),
        },
        REMOVE: {
          actions: assign(({ context, event }) =>
            push(context, { kind: "set", sku: event.line.sku, name: event.line.name, price: event.line.price, qty: 0 }),
          ),
        },
        APPLY_PROMO: {
          guard: ({ context }) => context.promoDraft.trim() !== "",
          actions: assign(({ context }) => push(context, { kind: "promo", code: context.promoDraft.trim() })),
        },
        REMOVE_PROMO: {
          actions: assign(({ context }) => push(context, { kind: "promo", code: null })),
        },
        REORDER: {
          actions: assign(({ context, event }) =>
            push(context, { kind: "reorder", orderId: event.orderId, lines: event.lines }),
          ),
        },
        PLACE_ORDER: { guard: "canPlace", target: "placing" },
      },
    },
    placing: {
      invoke: {
        src: "placeOrderCall",
        onDone: {
          target: "ready",
          actions: assign(({ event }) => ({
            base: EMPTY_CART,
            lastOrder: { id: event.output.id, total: event.output.total },
            orderError: null,
          })),
        },
        onError: { target: "ready", actions: assign({ orderError: ({ event }) => messageOf(event.error) }) },
      },
    },
  },
});
