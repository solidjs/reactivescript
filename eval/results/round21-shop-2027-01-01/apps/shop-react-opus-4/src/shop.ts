// The state that belongs to the whole app: the open page, the cart, and everything still waiting for the server.
//
// The cart as shown is never stored. It is the server's last answer (`base`) with the unanswered changes (`ops`)
// replayed on top. Answers arrive in the order the server handled the changes, so the newest answer already holds
// every change answered before it and none of those still in `ops`. Undoing a declined change is just dropping it.
import { createContext, useContext, useSyncExternalStore } from "react";
import * as api from "./api.js";
import type { Cart, Line, Product } from "./api.js";

export type Tab = "shop" | "cart" | "orders";

type Item = Omit<Line, "qty">;
type Change =
  | { kind: "quantity"; item: Item; qty: number }
  | { kind: "apply"; code: string }
  | { kind: "removePromo" }
  | { kind: "reorder"; id: number; lines: Line[] };
/** `at` is when the change was made, on the store's clock */
type Op = Change & { at: number };

/** a declined request's message; `at` is when it was declined */
type Failure = { message: string; at: number };
export type DetailFailure = Failure & { kind: "cancel" | "reorder" };

type CartState =
  | { status: "loading" }
  | { status: "error"; message: string }
  /** `stale`: the amounts in `base` are not the server's (an order has just emptied the cart) */
  | { status: "ready"; base: Cart; stale: boolean };

export type State = {
  tab: Tab;
  /** counts page openings, so that each opening loads afresh */
  visit: number;
  cart: CartState;
  ops: Op[];
  changeError: Failure | null;
  promoInput: string;
  promoError: Failure | null;
  order: { status: "none" } | { status: "placing" } | { status: "placed"; id: number; total: number };
  orderError: Failure | null;
  /** orders cancelled here, whether or not the server has answered yet; they win over a list read earlier */
  cancelled: ReadonlySet<number>;
  selected: number | null;
  detailErrors: DetailFailure[];
};

export type CartView = {
  lines: Line[];
  count: number;
  promo: { status: "none" } | { status: "applying"; code: string } | { status: "applied"; code: string };
  /** the server's amounts, or null while they are not known for the cart as shown */
  amounts: Pick<Cart, "subtotal" | "discount" | "delivery" | "total"> | null;
  hasDiscount: boolean;
};

const EMPTY: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

function withQuantity(lines: Line[], item: Item, qty: number): Line[] {
  if (qty <= 0) return lines.filter(l => l.sku !== item.sku);
  if (lines.some(l => l.sku === item.sku)) return lines.map(l => (l.sku === item.sku ? { ...l, qty } : l));
  return [...lines, { sku: item.sku, name: item.name, price: item.price, qty }];
}

const quantityIn = (lines: Line[], sku: string) => lines.find(l => l.sku === sku)?.qty ?? 0;

/** the cart as shown, or null while there is none */
export function viewCart({ cart, ops }: State): CartView | null {
  if (cart.status !== "ready") return null;
  const { base, stale } = cart;
  let lines = base.lines;
  let promo: CartView["promo"] = base.promo === null ? { status: "none" } : { status: "applied", code: base.promo };
  let hasDiscount = base.promo !== null;
  for (const op of ops) {
    if (op.kind === "quantity") lines = withQuantity(lines, op.item, op.qty);
    else if (op.kind === "reorder") {
      for (const l of op.lines) lines = withQuantity(lines, l, quantityIn(lines, l.sku) + l.qty);
    } else if (op.kind === "apply") promo = { status: "applying", code: op.code };
    else {
      promo = { status: "none" };
      hasDiscount = false;
    }
  }
  return {
    lines,
    count: lines.reduce((n, l) => n + l.qty, 0),
    promo,
    amounts: ops.length > 0 || stale ? null : base,
    hasDiscount,
  };
}

/** whether the cart may be changed now */
export const canChangeCart = (s: State) => s.cart.status === "ready" && s.order.status !== "placing";

export const canPlaceOrder = (s: State) => {
  const view = viewCart(s);
  return canChangeCart(s) && view !== null && view.lines.length > 0 && view.amounts !== null;
};

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** An error goes away once a request made after it is accepted; one made before it says nothing about it. */
const afterAccepted = (error: Failure | null, madeAt: number) => (error && madeAt > error.at ? null : error);

export function createShop(onOrderPlaced: () => void) {
  let state: State = {
    tab: "shop",
    visit: 0,
    cart: { status: "loading" },
    ops: [],
    changeError: null,
    promoInput: "",
    promoError: null,
    order: { status: "none" },
    orderError: null,
    cancelled: new Set(),
    selected: null,
    detailErrors: [],
  };
  const listeners = new Set<() => void>();
  const set = (patch: Partial<State>) => {
    state = { ...state, ...patch };
    for (const l of listeners) l();
  };
  let clock = 0;
  const tick = () => ++clock;
  let started = false;

  async function loadCart() {
    set({ cart: { status: "loading" } });
    try {
      const base = await api.fetchCart();
      set({ cart: { status: "ready", base, stale: false } });
    } catch (e) {
      set({ cart: { status: "error", message: messageOf(e) } });
    }
  }

  /** ask for the amounts of the cart that an order has just emptied */
  async function refreshEmptied() {
    const emptied: CartState = { status: "ready", base: EMPTY, stale: true };
    set({ cart: emptied });
    let base = EMPTY; // if the read fails: nothing in the cart, nothing to pay
    try {
      base = await api.fetchCart();
    } catch {
      // the next change's answer brings the server's amounts
    }
    // a change answered meanwhile has brought a newer cart
    if (state.cart === emptied) set({ cart: { status: "ready", base, stale: false } });
  }

  function declinedInDetail(kind: DetailFailure["kind"], id: number, madeAt: number, e: unknown): DetailFailure[] {
    if (state.selected !== id) return state.detailErrors;
    const kept = state.detailErrors.filter(x => x.at > madeAt && x.kind !== kind);
    return [...kept, { kind, message: messageOf(e), at: tick() }];
  }
  const acceptedInDetail = (madeAt: number) => state.detailErrors.filter(x => x.at > madeAt);

  function send(op: Op): Promise<Cart> {
    switch (op.kind) {
      case "quantity": return api.setQuantity(op.item.sku, op.qty);
      case "apply": return api.applyPromo(op.code);
      case "removePromo": return api.removePromo();
      case "reorder": return api.reorder(op.id);
    }
  }

  function accepted(op: Op): Partial<State> {
    switch (op.kind) {
      case "quantity": return { changeError: afterAccepted(state.changeError, op.at) };
      case "apply": return {
        promoError: afterAccepted(state.promoError, op.at),
        promoInput: state.promoInput.trim() === op.code ? "" : state.promoInput,
      };
      case "removePromo": return { promoError: afterAccepted(state.promoError, op.at) };
      case "reorder": return { detailErrors: acceptedInDetail(op.at) };
    }
  }

  function declined(op: Op, e: unknown): Partial<State> {
    switch (op.kind) {
      case "quantity": return { changeError: { message: messageOf(e), at: tick() } };
      case "apply":
      case "removePromo": return { promoError: { message: messageOf(e), at: tick() } };
      case "reorder": return { detailErrors: declinedInDetail("reorder", op.id, op.at, e) };
    }
  }

  async function change(c: Change) {
    if (!canChangeCart(state)) return;
    const op: Op = { ...c, at: tick() };
    set({ ops: [...state.ops, op] });
    const others = () => state.ops.filter(o => o !== op);
    try {
      const base = await send(op);
      set({ cart: { status: "ready", base, stale: false }, ops: others(), ...accepted(op) });
    } catch (e) {
      set({ ops: others(), ...declined(op, e) });
    }
  }

  const shownQuantity = (sku: string) => quantityIn(viewCart(state)?.lines ?? [], sku);

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getState: () => state,

    /** load the cart as the app opens; StrictMode runs effects twice, the cart is asked once */
    start() {
      if (started) return;
      started = true;
      void loadCart();
    },
    retryCart() {
      if (state.cart.status === "error") void loadCart();
    },

    openTab(tab: Tab) {
      if (tab !== state.tab) set({ tab, visit: state.visit + 1, selected: null, detailErrors: [] });
    },

    add(product: Product) {
      const qty = shownQuantity(product.sku);
      if (qty < product.stock) void change({ kind: "quantity", item: product, qty: qty + 1 });
    },
    step(line: Line, by: 1 | -1) {
      const qty = shownQuantity(line.sku);
      if (qty > 0) void change({ kind: "quantity", item: line, qty: qty + by });
    },
    remove(line: Line) {
      if (shownQuantity(line.sku) > 0) void change({ kind: "quantity", item: line, qty: 0 });
    },

    typePromo(promoInput: string) { set({ promoInput }); },
    applyPromo() {
      const code = state.promoInput.trim();
      if (code) void change({ kind: "apply", code });
    },
    removePromo() {
      if (viewCart(state)?.promo.status === "applied") void change({ kind: "removePromo" });
    },

    async placeOrder() {
      if (!canPlaceOrder(state)) return;
      const madeAt = tick();
      set({ order: { status: "placing" } });
      try {
        const { id, total } = await api.placeOrder();
        set({ order: { status: "placed", id, total }, orderError: afterAccepted(state.orderError, madeAt) });
        void refreshEmptied();
        onOrderPlaced();
      } catch (e) {
        set({ order: { status: "none" }, orderError: { message: messageOf(e), at: tick() } });
      }
    },

    select(id: number) {
      if (id !== state.selected) set({ selected: id, detailErrors: [] });
    },
    async cancel(id: number) {
      if (state.cancelled.has(id)) return;
      const madeAt = tick();
      set({ cancelled: new Set(state.cancelled).add(id) });
      try {
        await api.cancelOrder(id);
        set({ detailErrors: acceptedInDetail(madeAt) });
      } catch (e) {
        const cancelled = new Set(state.cancelled);
        cancelled.delete(id);
        set({ cancelled, detailErrors: declinedInDetail("cancel", id, madeAt, e) });
      }
    },
    reorder(id: number, lines: Line[]) { void change({ kind: "reorder", id, lines }); },
  };
}

export type Shop = ReturnType<typeof createShop>;

export const ShopContext = createContext<Shop | null>(null);

/** the app's state and the actions on it */
export function useShop(): { shop: Shop; state: State } {
  const shop = useContext(ShopContext);
  if (!shop) throw new Error("useShop needs a ShopContext");
  return { shop, state: useSyncExternalStore(shop.subscribe, shop.getState) };
}
