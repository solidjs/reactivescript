// The app-wide state: the cart, the changes to it still waiting for the server, and what outlives a page.
import * as api from "./api.js";
import type { Cart, Line, Product } from "./api.js";

type CartChange =
  | { kind: "set"; sku: string; name: string; price: number; qty: number }
  | { kind: "reorder"; lines: Line[] }
  | { kind: "apply"; code: string }
  | { kind: "remove" };
/** `seq` says when a change was made, on the same clock as a `Failure`'s `at`. */
type Pending = CartChange & { seq: number };
type Failure = { message: string; at: number };
type OrderFailure = Failure & { kind: "cancel" | "reorder"; orderId: number };

export type ShopState = {
  load: { status: "loading" } | { status: "failed"; message: string } | { status: "ready" };
  /** the server's last answer; only meaningful once `load` is ready */
  server: Cart;
  /** the server's amounts for `server` are not known (it has just been emptied by an order) */
  amountsUnknown: boolean;
  /** changes the server has not answered, in the order they were made */
  pending: readonly Pending[];
  changeError: Failure | null;
  promoError: Failure | null;
  promoDraft: string;
  placing: boolean;
  placed: { id: number; total: number } | null;
  orderError: string | null;
  /** orders cancelled here: waiting for the server, or accepted by it */
  cancelled: ReadonlySet<number>;
  orderFailures: readonly OrderFailure[];
  /** goes up with every order placed, when a list of orders on screen is out of date */
  ordersVersion: number;
};

export type PromoView = { status: "none" } | { status: "applying"; code: string } | { status: "applied"; code: string };
export type CartView = { lines: Line[]; promo: PromoView; hasDiscount: boolean; updating: boolean };

const EMPTY: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

function withQuantity(lines: Line[], item: Line): Line[] {
  if (item.qty <= 0) return lines.filter(l => l.sku !== item.sku);
  if (lines.some(l => l.sku === item.sku)) return lines.map(l => (l.sku === item.sku ? { ...l, qty: item.qty } : l));
  return [...lines, { sku: item.sku, name: item.name, price: item.price, qty: item.qty }];
}
const quantityIn = (lines: Line[], sku: string) => lines.find(l => l.sku === sku)?.qty ?? 0;

/** The cart as shown: the server's last answer with the unanswered changes made on top of it. */
export function cartView(state: ShopState): CartView {
  let lines = state.server.lines;
  let code = state.server.promo;
  let applying: string | null = null;
  for (const change of state.pending) {
    switch (change.kind) {
      case "set":
        lines = withQuantity(lines, change);
        break;
      case "reorder":
        for (const l of change.lines) lines = withQuantity(lines, { ...l, qty: quantityIn(lines, l.sku) + l.qty });
        break;
      case "apply":
        applying = change.code;
        break;
      case "remove":
        applying = null;
        code = null;
        break;
    }
  }
  return {
    lines,
    promo: applying !== null ? { status: "applying", code: applying } : code !== null ? { status: "applied", code } : { status: "none" },
    hasDiscount: code !== null,
    updating: state.pending.length > 0 || state.amountsUnknown,
  };
}

/** Whether the buttons that change the cart work. */
export const canChangeCart = (state: ShopState) => state.load.status === "ready" && !state.placing;

export function canPlaceOrder(state: ShopState) {
  const view = cartView(state);
  return canChangeCart(state) && view.lines.length > 0 && !view.updating;
}

/** An error goes away once something made after it is accepted. */
const unlessOlder = (failure: Failure | null, seq: number) => (failure && failure.at < seq ? null : failure);

export function createShop() {
  let state: ShopState = {
    load: { status: "loading" },
    server: EMPTY,
    amountsUnknown: false,
    pending: [],
    changeError: null,
    promoError: null,
    promoDraft: "",
    placing: false,
    placed: null,
    orderError: null,
    cancelled: new Set(),
    orderFailures: [],
    ordersVersion: 0,
  };
  const listeners = new Set<() => void>();
  const set = (patch: Partial<ShopState>) => {
    state = { ...state, ...patch };
    for (const listener of [...listeners]) listener();
  };

  let clock = 0;
  const tick = () => ++clock;
  let started = false;
  let cartChanges = 0; // how many were made, orders included

  async function loadCart() {
    try {
      const server = await api.fetchCart();
      set({ load: { status: "ready" }, server });
    } catch (error) {
      set({ load: { status: "failed", message: messageOf(error) } });
    }
  }

  // Once an order has emptied the cart, only the server knows the empty cart's amounts. A change made meanwhile
  // brings them with its answer, and makes an answer to this question out of date.
  async function askAmounts(delay = 1000) {
    const askedAt = cartChanges;
    const outdated = () => cartChanges !== askedAt || !state.amountsUnknown;
    try {
      const server = await api.fetchCart();
      if (!outdated()) set({ server, amountsUnknown: false });
    } catch {
      setTimeout(() => {
        if (!outdated()) void askAmounts(Math.min(delay * 2, 30_000));
      }, delay);
    }
  }

  async function changeCart(
    change: CartChange,
    send: () => Promise<Cart>,
    accepted: (seq: number) => Partial<ShopState>,
    declined: (failure: Failure, seq: number) => Partial<ShopState>,
  ) {
    const seq = tick();
    cartChanges++;
    const others = () => state.pending.filter(p => p.seq !== seq);
    set({ pending: [...state.pending, { ...change, seq }] });
    try {
      const server = await send();
      set({ server, amountsUnknown: false, pending: others(), ...accepted(seq) });
    } catch (error) {
      set({ pending: others(), ...declined({ message: messageOf(error), at: tick() }, seq) });
      if (state.amountsUnknown && state.pending.length === 0) void askAmounts();
    }
  }

  function setQuantity(item: { sku: string; name: string; price: number }, qty: number) {
    void changeCart(
      { kind: "set", sku: item.sku, name: item.name, price: item.price, qty },
      () => api.setQuantity(item.sku, qty),
      seq => ({ changeError: unlessOlder(state.changeError, seq) }),
      changeError => ({ changeError }),
    );
  }

  const shownQuantity = (sku: string) => quantityIn(cartView(state).lines, sku);
  /** the failures left once something made at `seq` on the order is answered */
  const failuresAfter = (orderId: number, seq: number) =>
    state.orderFailures.filter(f => f.orderId !== orderId || f.at > seq);

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Loads the cart; only the first call does anything. */
    start() {
      if (started) return;
      started = true;
      void loadCart();
    },
    retryCart() {
      if (state.load.status !== "failed") return;
      set({ load: { status: "loading" } });
      void loadCart();
    },

    add(product: Product) {
      const qty = shownQuantity(product.sku);
      if (canChangeCart(state) && qty < product.stock) setQuantity(product, qty + 1);
    },
    /** Changes a line's quantity by one, up or down. */
    step(line: Line, by: 1 | -1) {
      const qty = shownQuantity(line.sku);
      if (canChangeCart(state) && qty > 0) setQuantity(line, qty + by);
    },
    remove(line: Line) {
      if (canChangeCart(state) && shownQuantity(line.sku) > 0) setQuantity(line, 0);
    },

    setPromoDraft: (promoDraft: string) => set({ promoDraft }),
    applyPromo() {
      const code = state.promoDraft.trim();
      if (!canChangeCart(state) || !code) return;
      void changeCart(
        { kind: "apply", code },
        () => api.applyPromo(code),
        seq => ({
          promoError: unlessOlder(state.promoError, seq),
          promoDraft: state.promoDraft.trim() === code ? "" : state.promoDraft,
        }),
        promoError => ({ promoError }),
      );
    },
    removePromo() {
      if (!canChangeCart(state)) return;
      void changeCart(
        { kind: "remove" },
        () => api.removePromo(),
        seq => ({ promoError: unlessOlder(state.promoError, seq) }),
        promoError => ({ promoError }),
      );
    },

    async placeOrder() {
      if (!canPlaceOrder(state)) return;
      cartChanges++;
      set({ placing: true, placed: null, orderError: null });
      try {
        const placed = await api.placeOrder();
        set({ placing: false, placed, server: EMPTY, amountsUnknown: true, ordersVersion: state.ordersVersion + 1 });
        void askAmounts();
      } catch (error) {
        set({ placing: false, orderError: messageOf(error) });
      }
    },

    reorder(orderId: number, lines: Line[]) {
      if (!canChangeCart(state)) return;
      void changeCart(
        { kind: "reorder", lines },
        () => api.reorder(orderId),
        seq => ({ orderFailures: failuresAfter(orderId, seq) }),
        (failure, seq) => ({
          orderFailures: [...failuresAfter(orderId, seq).filter(f => f.orderId !== orderId || f.kind !== "reorder"),
            { ...failure, kind: "reorder", orderId }],
        }),
      );
    },
    async cancelOrder(orderId: number) {
      if (state.cancelled.has(orderId)) return;
      const seq = tick();
      set({ cancelled: new Set(state.cancelled).add(orderId) });
      try {
        await api.cancelOrder(orderId);
        set({ orderFailures: failuresAfter(orderId, seq) });
      } catch (error) {
        const cancelled = new Set(state.cancelled);
        cancelled.delete(orderId);
        set({
          cancelled,
          orderFailures: [...failuresAfter(orderId, seq).filter(f => f.orderId !== orderId || f.kind !== "cancel"),
            { kind: "cancel", orderId, message: messageOf(error), at: tick() }],
        });
      }
    },
    /** Called when another order is selected. */
    clearOrderFailures: () => set({ orderFailures: [] }),
  };
}
export type Shop = ReturnType<typeof createShop>;
