import { assign, enqueueActions, fromPromise, sendParent, setup } from "xstate";
import {
  applyPromo,
  cancelOrder,
  fetchCart,
  fetchOrder,
  fetchOrders,
  fetchProducts,
  placeOrder,
  removePromo,
  reorder,
  setQuantity,
} from "./api.js";
import type { Aisle, Cart, Line, Order, Product } from "./api.js";

/* ---------- types ---------- */

/** a write to the server, as the app asked for it */
export type Op =
  | { kind: "set"; sku: string; name: string; price: number; qty: number }
  | { kind: "promo"; code: string }
  | { kind: "removePromo" }
  | { kind: "reorder"; orderId: number; lines: Line[] }
  | { kind: "place" }
  | { kind: "cancel"; orderId: number };

/** a write the server has not answered yet; `id` counts the writes in the order they were made */
export type Pending = { id: number; op: Op };

type PlacedAnswer = { id: number; total: number };
type CancelAnswer = { id: number; status: "cancelled" };
export type Answer = Cart | PlacedAnswer | CancelAnswer;

/** an error, and the id of the first write made after it, so that only later writes clear it */
export type Fail = { message: string; from: number };

export type Ctx = {
  cart: Cart | null; // the server's last answer; null until the cart has loaded
  cartError: string | null;
  ops: Pending[];
  nextId: number;
  promoInput: string;
  changeError: Fail | null;
  promoError: Fail | null;
  orderError: Fail | null;
  detailError: (Fail & { kind: "cancel" | "reorder" }) | null;
  orderStatus: string | null;
  aisle: Aisle;
  products: Product[] | null;
  productsError: string | null;
  orders: Order[];
  ordersError: string | null;
  selected: number | null;
  detail: Line[] | null;
  detailLoadError: string | null;
};

export type Ev =
  | { type: "GO_SHOP" }
  | { type: "GO_CART" }
  | { type: "GO_ORDERS" }
  | { type: "SELECT_AISLE"; aisle: Aisle }
  | { type: "RETRY_PRODUCTS" }
  | { type: "RETRY_CART" }
  | { type: "SET_QTY"; sku: string; name: string; price: number; qty: number }
  | { type: "PROMO_INPUT"; value: string }
  | { type: "APPLY_PROMO" }
  | { type: "REMOVE_PROMO" }
  | { type: "PLACE_ORDER" }
  | { type: "SELECT_ORDER"; id: number }
  | { type: "CANCEL_ORDER" }
  | { type: "REORDER"; orderId: number; lines: Line[] }
  | { type: "OP_ANSWERED"; id: number; ok: boolean; result: Answer | null; message: string };

type E<T extends Ev["type"]> = Extract<Ev, { type: T }>;

/* ---------- pure helpers ---------- */

export const emptyCart: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

export const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;

export const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const isPlacing = (ops: Pending[]) => ops.some((p) => p.op.kind === "place");

/** the writes that change the cart (and so make the amounts `updating`) */
export const cartWrites = (ops: Pending[]) => ops.filter((p) => p.op.kind !== "place" && p.op.kind !== "cancel");

/** the cart as the screen shows it: the server's lines with every unanswered write applied in order */
export function shownLines(cart: Cart | null, ops: Pending[]): Line[] {
  if (!cart) return [];
  const lines: Line[] = cart.lines.map((l) => ({ ...l }));
  for (const { op } of ops) {
    if (op.kind === "set") {
      const i = lines.findIndex((l) => l.sku === op.sku);
      if (op.qty <= 0) {
        if (i >= 0) lines.splice(i, 1);
      } else if (i >= 0) {
        lines[i] = { ...lines[i], qty: op.qty };
      } else {
        lines.push({ sku: op.sku, name: op.name, price: op.price, qty: op.qty });
      }
    } else if (op.kind === "reorder") {
      for (const l of op.lines) {
        const i = lines.findIndex((x) => x.sku === l.sku);
        if (i >= 0) lines[i] = { ...lines[i], qty: lines[i].qty + l.qty };
        else lines.push({ sku: l.sku, name: l.name, price: l.price, qty: l.qty });
      }
    }
  }
  return lines;
}

export function qtyOf(lines: Line[], sku: string) {
  return lines.find((l) => l.sku === sku)?.qty ?? 0;
}

/** the promo as the screen shows it */
export function shownPromo(cart: Cart | null, ops: Pending[]) {
  const last = [...ops].reverse().find((p) => p.op.kind === "promo" || p.op.kind === "removePromo");
  if (!last) return { code: cart?.promo ?? null, applying: null as string | null, removing: false };
  if (last.op.kind === "promo") return { code: null, applying: last.op.code, removing: false };
  return { code: null, applying: null, removing: true };
}

export function displayStatus(o: Order, ops: Pending[]): "placed" | "cancelled" {
  return ops.some((p) => p.op.kind === "cancel" && p.op.orderId === o.id) ? "cancelled" : o.status;
}

const clearIf = <T extends Fail>(err: T | null, id: number): T | null => (err !== null && id >= err.from ? null : err);

/** applies a server answer to the context: the answer, the op's removal, and the errors it clears or sets */
function settle(ctx: Ctx, ev: E<"OP_ANSWERED">): Ctx {
  const found = ctx.ops.find((p) => p.id === ev.id);
  const base: Ctx = { ...ctx, ops: ctx.ops.filter((p) => p.id !== ev.id) };
  if (!found) return base;
  const { id, op } = found;

  if (!ev.ok) {
    const from = ctx.nextId;
    switch (op.kind) {
      case "set":
        return { ...base, changeError: { message: ev.message, from } };
      case "promo":
      case "removePromo":
        return { ...base, promoError: { message: ev.message, from } };
      case "place":
        return { ...base, orderError: { message: ev.message, from } };
      case "reorder":
      case "cancel":
        return { ...base, detailError: { kind: op.kind, message: ev.message, from } };
    }
  }

  const answer = ev.result;
  switch (op.kind) {
    case "set":
      return { ...base, cart: answer as Cart, changeError: clearIf(ctx.changeError, id) };
    case "promo":
      return {
        ...base,
        cart: answer as Cart,
        promoError: clearIf(ctx.promoError, id),
        promoInput: ctx.promoInput.trim() === op.code ? "" : ctx.promoInput,
      };
    case "removePromo":
      return { ...base, cart: answer as Cart, promoError: clearIf(ctx.promoError, id) };
    case "reorder":
      return { ...base, cart: answer as Cart, detailError: clearIf(ctx.detailError, id) };
    case "place": {
      const r = answer as PlacedAnswer;
      return {
        ...base,
        cart: emptyCart,
        orderStatus: `order #${r.id} placed · ${usd(r.total)}`,
        orderError: clearIf(ctx.orderError, id),
      };
    }
    case "cancel":
      return {
        ...base,
        orders: ctx.orders.map((o) => (o.id === op.orderId ? { ...o, status: "cancelled" as const } : o)),
        detailError: clearIf(ctx.detailError, id),
      };
  }
  return base;
}

function run(op: Op): Promise<Answer> {
  switch (op.kind) {
    case "set":
      return setQuantity(op.sku, op.qty);
    case "promo":
      return applyPromo(op.code);
    case "removePromo":
      return removePromo();
    case "reorder":
      return reorder(op.orderId);
    case "place":
      return placeOrder();
    case "cancel":
      return cancelOrder(op.orderId);
  }
}

/* ---------- machines ---------- */

/** one write to the server: runs it, and reports its answer to the parent */
const writeOp = setup({
  types: { input: {} as { id: number; op: Op } },
  actors: { run: fromPromise<Answer, { op: Op }>(({ input }) => run(input.op)) },
}).createMachine({
  context: ({ input }) => ({ id: input.id, op: input.op }),
  initial: "sending",
  states: {
    sending: {
      invoke: {
        src: "run",
        input: ({ context }) => ({ op: context.op }),
        onDone: {
          target: "settled",
          actions: sendParent(({ context, event }) => ({
            type: "OP_ANSWERED",
            id: context.id,
            ok: true,
            result: event.output,
            message: "",
          })),
        },
        onError: {
          target: "settled",
          actions: sendParent(({ context, event }) => ({
            type: "OP_ANSWERED",
            id: context.id,
            ok: false,
            result: null,
            message: messageOf(event.error),
          })),
        },
      },
    },
    settled: { type: "final" },
  },
});

const notPlacing = ({ context }: { context: Ctx }) => !isPlacing(context.ops);

const canPlace = ({ context }: { context: Ctx }) =>
  !isPlacing(context.ops) &&
  shownLines(context.cart, context.ops).length > 0 &&
  cartWrites(context.ops).length === 0;

const canApply = ({ context }: { context: Ctx }) => !isPlacing(context.ops) && context.promoInput.trim() !== "";

const canReorder = ({ context }: { context: Ctx }) =>
  !isPlacing(context.ops) && context.detail !== null && context.selected !== null;

const canCancel = ({ context }: { context: Ctx }) => {
  if (context.selected === null || context.detail === null) return false;
  const o = context.orders.find((x) => x.id === context.selected);
  return o !== undefined && displayStatus(o, context.ops) === "placed";
};

export const appMachine = setup({
  types: { context: {} as Ctx, events: {} as Ev },
  actors: {
    writeOp,
    loadCart: fromPromise<Cart>(() => fetchCart()),
    loadProducts: fromPromise<Product[], Aisle>(({ input }) => fetchProducts(input)),
    loadOrders: fromPromise<Order[]>(() => fetchOrders()),
    loadOrder: fromPromise<{ id: number; lines: Line[] }, number>(({ input }) => fetchOrder(input)),
  },
  actions: {
    resetShop: assign({ aisle: "fruit" as Aisle, products: null, productsError: null }),
    selectAisle: assign({
      aisle: ({ event }) => (event as Extract<Ev, { type: "SELECT_AISLE" }>).aisle,
      products: null,
      productsError: null,
    }),
    selectOrder: assign({
      selected: ({ event }) => (event as Extract<Ev, { type: "SELECT_ORDER" }>).id,
      detail: null,
      detailLoadError: null,
      detailError: null,
    }),
    resetOrders: assign({
      selected: null,
      detail: null,
      detailLoadError: null,
      detailError: null,
      orders: [],
      ordersError: null,
    }),
  },
}).createMachine({
  id: "corner-shop",
  type: "parallel",
  context: {
    cart: null,
    cartError: null,
    ops: [],
    nextId: 1,
    promoInput: "",
    changeError: null,
    promoError: null,
    orderError: null,
    detailError: null,
    orderStatus: null,
    aisle: "fruit",
    products: null,
    productsError: null,
    orders: [],
    ordersError: null,
    selected: null,
    detail: null,
    detailLoadError: null,
  },
  on: {
    PROMO_INPUT: { actions: assign({ promoInput: ({ event }) => event.value }) },
    OP_ANSWERED: { actions: assign(({ context, event }) => settle(context, event as E<"OP_ANSWERED">)) },
  },
  states: {
    // the cart belongs to the whole app: loaded once, then every page shows it
    cart: {
      initial: "loading",
      states: {
        loading: {
          invoke: {
            src: "loadCart",
            onDone: { target: "loaded", actions: assign({ cart: ({ event }) => event.output }) },
            onError: {
              target: "failed",
              actions: assign({ cartError: ({ event }) => messageOf(event.error) }),
            },
          },
        },
        failed: {
          on: { RETRY_CART: { target: "loading", actions: assign({ cartError: null }) } },
        },
        loaded: {
          on: {
            SET_QTY: {
              guard: notPlacing,
              actions: enqueueActions(({ context, event, enqueue }) => {
                const id = context.nextId;
                const ev = event as E<"SET_QTY">;
                const op: Op = { kind: "set", sku: ev.sku, name: ev.name, price: ev.price, qty: ev.qty };
                enqueue.assign({ ops: [...context.ops, { id, op }], nextId: id + 1 });
                enqueue.spawnChild("writeOp", { input: { id, op } });
              }),
            },
            APPLY_PROMO: {
              guard: canApply,
              actions: enqueueActions(({ context, event, enqueue }) => {
                const id = context.nextId;
                                const op: Op = { kind: "promo", code: context.promoInput.trim() };
                enqueue.assign({ ops: [...context.ops, { id, op }], nextId: id + 1 });
                enqueue.spawnChild("writeOp", { input: { id, op } });
              }),
            },
            REMOVE_PROMO: {
              guard: notPlacing,
              actions: enqueueActions(({ context, event, enqueue }) => {
                const id = context.nextId;
                                const op: Op = { kind: "removePromo" };
                enqueue.assign({ ops: [...context.ops, { id, op }], nextId: id + 1 });
                enqueue.spawnChild("writeOp", { input: { id, op } });
              }),
            },
            REORDER: {
              guard: canReorder,
              actions: enqueueActions(({ context, event, enqueue }) => {
                const id = context.nextId;
                const ev = event as E<"REORDER">;
                const op: Op = { kind: "reorder", orderId: ev.orderId, lines: ev.lines };
                enqueue.assign({ ops: [...context.ops, { id, op }], nextId: id + 1 });
                enqueue.spawnChild("writeOp", { input: { id, op } });
              }),
            },
            PLACE_ORDER: {
              guard: canPlace,
              actions: enqueueActions(({ context, event, enqueue }) => {
                const id = context.nextId;
                                const op: Op = { kind: "place" };
                enqueue.assign({ ops: [...context.ops, { id, op }], nextId: id + 1 });
                enqueue.spawnChild("writeOp", { input: { id, op } });
              }),
            },
          },
        },
      },
    },

    // the open page; leaving the shop or orders page discards it
    view: {
      initial: "shopPage",
      states: {
        shopPage: {
          initial: "loading",
          on: {
            GO_CART: { target: "cartPage" },
            GO_ORDERS: { target: "ordersPage", actions: "resetOrders" },
          },
          states: {
            loading: {
              on: {
                SELECT_AISLE: {
                  guard: ({ context, event }) => event.aisle !== context.aisle,
                  target: "loading",
                  reenter: true,
                  actions: "selectAisle",
                },
              },
              invoke: {
                src: "loadProducts",
                input: ({ context }) => context.aisle,
                onDone: {
                  target: "loaded",
                  actions: assign({ products: ({ event }) => event.output, productsError: null }),
                },
                onError: {
                  target: "failed",
                  actions: assign({ productsError: ({ event }) => messageOf(event.error) }),
                },
              },
            },
            loaded: {
              on: {
                SELECT_AISLE: {
                  guard: ({ context, event }) => event.aisle !== context.aisle,
                  target: "loading",
                  actions: "selectAisle",
                },
              },
            },
            failed: {
              on: {
                SELECT_AISLE: {
                  guard: ({ context, event }) => event.aisle !== context.aisle,
                  target: "loading",
                  actions: "selectAisle",
                },
                RETRY_PRODUCTS: { target: "loading", actions: assign({ productsError: null }) },
              },
            },
          },
        },

        cartPage: {
          on: {
            GO_SHOP: { target: "shopPage", actions: "resetShop" },
            GO_ORDERS: { target: "ordersPage", actions: "resetOrders" },
          },
        },

        ordersPage: {
          type: "parallel",
          on: {
            GO_SHOP: { target: "shopPage", actions: "resetShop" },
            GO_CART: { target: "cartPage" },
            CANCEL_ORDER: {
              guard: canCancel,
              actions: enqueueActions(({ context, event, enqueue }) => {
                const id = context.nextId;
                                const op: Op = { kind: "cancel", orderId: context.selected ?? 0 };
                enqueue.assign({ ops: [...context.ops, { id, op }], nextId: id + 1 });
                enqueue.spawnChild("writeOp", { input: { id, op } });
              }),
            },
          },
          states: {
            list: {
              initial: "loading",
              states: {
                loading: {
                  invoke: {
                    src: "loadOrders",
                    onDone: {
                      target: "loaded",
                      actions: assign({ orders: ({ event }) => event.output, ordersError: null }),
                    },
                    onError: {
                      target: "failed",
                      actions: assign({ ordersError: ({ event }) => messageOf(event.error) }),
                    },
                  },
                },
                loaded: {},
                failed: {},
              },
            },
            detail: {
              initial: "none",
              states: {
                none: { on: { SELECT_ORDER: { target: "loading", actions: "selectOrder" } } },
                loading: {
                  on: { SELECT_ORDER: { target: "loading", reenter: true, actions: "selectOrder" } },
                  invoke: {
                    src: "loadOrder",
                    input: ({ context }) => context.selected ?? 0,
                    onDone: {
                      target: "loaded",
                      actions: assign({ detail: ({ event }) => event.output.lines }),
                    },
                    onError: {
                      target: "failed",
                      actions: assign({ detailLoadError: ({ event }) => messageOf(event.error) }),
                    },
                  },
                },
                loaded: { on: { SELECT_ORDER: { target: "loading", actions: "selectOrder" } } },
                failed: { on: { SELECT_ORDER: { target: "loading", actions: "selectOrder" } } },
              },
            },
          },
        },
      },
    },
  },
});
