import { assign, emit, fromPromise, setup } from "xstate";
import {
  applyPromo,
  fetchCart,
  placeOrder,
  removePromo,
  reorder,
  setQuantity,
  type Cart,
  type Line,
} from "./api.js";
import { messageOf, usd } from "./format.js";

/**
 * A cart change the user made that the server has not answered yet. The server handles one change at a time,
 * so the queue sends one change at a time, in the order they were made: the answers come back in that order too.
 */
export type Intent =
  | { kind: "quantity"; seq: number; sku: string; name: string; price: number; qty: number }
  | { kind: "promo"; seq: number; typed: string; code: string | null }
  | { kind: "reorder"; seq: number; orderId: number; lines: Line[] }
  | { kind: "placeOrder"; seq: number };

type Failure = { seq: number; message: string };

export type CartContext = {
  /** the cart as the server last answered it; null until it has loaded */
  cart: Cart | null;
  loadError: string | null;
  /** changes not yet answered, oldest first; the first one is in the air */
  queue: Intent[];
  seq: number;
  changeError: Failure | null;
  promoError: Failure | null;
  promoInput: string;
  orderStatus: string | null;
  orderError: string | null;
};

export type CartEvent =
  | { type: "retryLoad" }
  | { type: "setQuantity"; sku: string; name: string; price: number; qty: number }
  | { type: "typePromo"; value: string }
  | { type: "applyPromo" }
  | { type: "removePromo" }
  | { type: "placeOrder" }
  | { type: "reorder"; orderId: number; lines: Line[] };

type WriteResult = { kind: "cart"; cart: Cart } | { kind: "order"; id: number; total: number };

async function writeOne(intent: Intent): Promise<WriteResult> {
  switch (intent.kind) {
    case "quantity":
      return { kind: "cart", cart: await setQuantity(intent.sku, intent.qty) };
    case "promo":
      return { kind: "cart", cart: intent.code === null ? await removePromo() : await applyPromo(intent.code) };
    case "reorder":
      return { kind: "cart", cart: await reorder(intent.orderId) };
    case "placeOrder": {
      const placed = await placeOrder();
      return { kind: "order", id: placed.id, total: placed.total };
    }
  }
}

/** the cart's lines with one quantity set, as the server would set it */
function withQuantity(lines: Line[], sku: string, name: string, price: number, qty: number): Line[] {
  const at = lines.findIndex((l) => l.sku === sku);
  if (qty === 0) return lines.filter((l) => l.sku !== sku);
  if (at === -1) return [...lines, { sku, name, price, qty }];
  return lines.map((l, i) => (i === at ? { ...l, qty } : l));
}

function withAdded(lines: Line[], added: Line[]): Line[] {
  return added.reduce((acc, l) => {
    const at = acc.findIndex((x) => x.sku === l.sku);
    if (at === -1) return [...acc, { ...l }];
    return acc.map((x, i) => (i === at ? { ...x, qty: x.qty + l.qty } : x));
  }, lines);
}

export type PromoView = { kind: "none" } | { kind: "applied"; code: string } | { kind: "applying"; code: string };

/** what the pages show: the cart as shown, with the changes still waiting for the server applied to it */
export type CartView = {
  loaded: boolean;
  lines: Line[];
  count: number;
  promo: PromoView;
  /** a change is waiting for the server: the totals say `updating` */
  updating: boolean;
  /** an order is being placed: nothing can change the cart */
  placing: boolean;
};

export function viewOf(ctx: CartContext): CartView {
  let lines = ctx.cart?.lines ?? [];
  for (const i of ctx.queue) {
    if (i.kind === "quantity") lines = withQuantity(lines, i.sku, i.name, i.price, i.qty);
    else if (i.kind === "reorder") lines = withAdded(lines, i.lines);
  }
  const lastPromo = ctx.queue.filter((i) => i.kind === "promo").at(-1);
  let promo: PromoView;
  if (lastPromo && lastPromo.kind === "promo") {
    promo = lastPromo.code === null ? { kind: "none" } : { kind: "applying", code: lastPromo.code };
  } else {
    promo = ctx.cart?.promo ? { kind: "applied", code: ctx.cart.promo } : { kind: "none" };
  }
  return {
    loaded: ctx.cart !== null,
    lines,
    count: lines.reduce((n, l) => n + l.qty, 0),
    promo,
    updating: ctx.queue.some((i) => i.kind !== "placeOrder"),
    placing: ctx.queue.some((i) => i.kind === "placeOrder"),
  };
}

/** the badge: `cart (<n>)`, or `cart` until the cart has loaded */
export function cartLabel(ctx: CartContext): string {
  const v = viewOf(ctx);
  return v.loaded ? `cart (${v.count})` : "cart";
}

const enqueue = (ctx: CartContext, make: (seq: number) => Intent): Partial<CartContext> => ({
  queue: [...ctx.queue, make(ctx.seq)],
  seq: ctx.seq + 1,
});

function acceptCart(ctx: CartContext, out: WriteResult): Partial<CartContext> {
  const head = ctx.queue[0];
  const cart = out.kind === "cart" ? out.cart : ctx.cart;
  return {
    cart,
    queue: ctx.queue.slice(1),
    // a quantity change made after a decline, once accepted, clears that decline's error
    changeError:
      head.kind === "quantity" && ctx.changeError && head.seq > ctx.changeError.seq ? null : ctx.changeError,
    promoError: head.kind === "promo" && ctx.promoError && head.seq > ctx.promoError.seq ? null : ctx.promoError,
    promoInput: head.kind === "promo" && ctx.promoInput === head.typed ? "" : ctx.promoInput,
  };
}

function acceptOrder(ctx: CartContext, out: WriteResult): Partial<CartContext> {
  if (out.kind !== "order") return {};
  return {
    // the server has emptied the cart; nothing is shown from it until it loads again
    cart: ctx.cart && { ...ctx.cart, lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 },
    queue: ctx.queue.slice(1),
    orderStatus: `order #${out.id} placed · ${usd(out.total)}`,
  };
}

function declineHead(ctx: CartContext, message: string): Partial<CartContext> {
  const head = ctx.queue[0];
  const queue = ctx.queue.slice(1);
  switch (head.kind) {
    case "quantity":
      return { queue, changeError: { seq: head.seq, message } };
    case "promo":
      return { queue, promoError: { seq: head.seq, message } };
    case "placeOrder":
      return { queue, orderError: message };
    case "reorder":
      return { queue };
  }
}

export const cartMachine = setup({
  types: {
    context: {} as CartContext,
    events: {} as CartEvent,
    emitted: {} as
      | { type: "reorderAccepted"; orderId: number }
      | { type: "reorderDeclined"; orderId: number; message: string },
  },
  actors: {
    loadCart: fromPromise<Cart>(() => fetchCart()),
    writeCart: fromPromise<WriteResult, Intent>(({ input }) => writeOne(input)),
  },
}).createMachine({
  id: "cart",
  context: {
    cart: null,
    loadError: null,
    queue: [],
    seq: 0,
    changeError: null,
    promoError: null,
    promoInput: "",
    orderStatus: null,
    orderError: null,
  },
  initial: "loading",
  on: {
    typePromo: { actions: assign(({ event }) => ({ promoInput: event.value })) },
  },
  states: {
    loading: {
      invoke: {
        src: "loadCart",
        onDone: { target: "ready", actions: assign(({ event }) => ({ cart: event.output, loadError: null })) },
        onError: {
          target: "loadFailed",
          actions: assign(({ event }) => ({ loadError: messageOf(event.error) })),
        },
      },
    },
    loadFailed: {
      on: { retryLoad: { target: "loading", actions: assign({ loadError: null }) } },
    },
    // Changes are only accepted once the cart has loaded, and never while an order is being placed.
    ready: {
      initial: "idle",
      on: {
        setQuantity: {
          guard: ({ context }) => !viewOf(context).placing,
          actions: assign(({ context, event }) =>
            enqueue(context, (seq) => ({
              kind: "quantity",
              seq,
              sku: event.sku,
              name: event.name,
              price: event.price,
              qty: event.qty,
            })),
          ),
        },
        applyPromo: {
          guard: ({ context }) => !viewOf(context).placing && context.promoInput.trim() !== "",
          actions: assign(({ context }) =>
            enqueue(context, (seq) => ({
              kind: "promo",
              seq,
              typed: context.promoInput,
              code: context.promoInput.trim(),
            })),
          ),
        },
        removePromo: {
          guard: ({ context }) => !viewOf(context).placing,
          actions: assign(({ context }) => enqueue(context, (seq) => ({ kind: "promo", seq, typed: "", code: null }))),
        },
        placeOrder: {
          guard: ({ context }) => {
            const v = viewOf(context);
            return v.lines.length > 0 && !v.updating && !v.placing;
          },
          actions: assign(({ context }) => ({
            ...enqueue(context, (seq) => ({ kind: "placeOrder", seq })),
            orderError: null,
            orderStatus: null,
          })),
        },
        reorder: {
          guard: ({ context }) => !viewOf(context).placing,
          actions: assign(({ context, event }) =>
            enqueue(context, (seq) => ({ kind: "reorder", seq, orderId: event.orderId, lines: event.lines })),
          ),
        },
      },
      states: {
        idle: {
          always: { guard: ({ context }) => context.queue.length > 0, target: "writing" },
        },
        writing: {
          invoke: {
            src: "writeCart",
            input: ({ context }) => context.queue[0],
            onDone: [
              {
                guard: ({ context }) => context.queue[0].kind === "placeOrder",
                target: "idle",
                actions: assign(({ context, event }) => acceptOrder(context, event.output)),
              },
              {
                guard: ({ context }) => context.queue[0].kind === "reorder",
                target: "idle",
                actions: [
                  emit(({ context }) => {
                    const head = context.queue[0];
                    return { type: "reorderAccepted" as const, orderId: head.kind === "reorder" ? head.orderId : -1 };
                  }),
                  assign(({ context, event }) => acceptCart(context, event.output)),
                ],
              },
              {
                target: "idle",
                actions: assign(({ context, event }) => acceptCart(context, event.output)),
              },
            ],
            onError: [
              {
                guard: ({ context }) => context.queue[0].kind === "reorder",
                target: "idle",
                actions: [
                  emit(({ context, event }) => {
                    const head = context.queue[0];
                    return {
                      type: "reorderDeclined" as const,
                      orderId: head.kind === "reorder" ? head.orderId : -1,
                      message: messageOf(event.error),
                    };
                  }),
                  assign(({ context }) => ({ queue: context.queue.slice(1) })),
                ],
              },
              {
                target: "idle",
                actions: assign(({ context, event }) => declineHead(context, messageOf(event.error))),
              },
            ],
          },
        },
      },
    },
  },
});
