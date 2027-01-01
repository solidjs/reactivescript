import * as api from "./api.js";
import type { Cart, Line, Order, Product } from "./api.js";
import { type Change, quantityOf, shownCart } from "./cart";
import { messageOf } from "./format";

export type Tab = "shop" | "cart" | "orders";

type Slot = "change" | "promo" | "order" | "cancel" | "reorder";
type Failure = { message: string; at: number };

export type ShopState = {
  tab: Tab;
  cart:
    | { status: "loading" }
    | { status: "failed"; message: string }
    /** `totalsKnown` is false from an order being placed until the server has told us about the emptied cart */
    | { status: "ready"; server: Cart; totalsKnown: boolean };
  /** unanswered cart changes, in the order they were made */
  changes: Change[];
  errors: Record<Slot, Failure | null>;
  promoInput: string;
  placing: boolean;
  lastPlaced: { id: number; total: number } | null;
  selectedOrder: number | null;
  /** orders with a cancel that is waiting for the server or was accepted */
  cancelled: ReadonlySet<number>;
  /** orders placed while the orders page is open: its list may have been read before them */
  newOrders: Order[];
};

const EMPTY_CART: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

export const canChangeCart = (s: ShopState) => s.cart.status === "ready" && !s.placing;
export const totalsKnown = (s: ShopState) =>
  s.cart.status === "ready" && s.cart.totalsKnown && s.changes.length === 0;
export const canPlaceOrder = (s: ShopState) =>
  canChangeCart(s) && totalsKnown(s) && s.cart.status === "ready" && s.cart.server.lines.length > 0;

/** The state that belongs to the whole app, and everything that changes it. */
export function createShop() {
  let state: ShopState = {
    tab: "shop",
    cart: { status: "loading" },
    changes: [],
    errors: { change: null, promo: null, order: null, cancel: null, reorder: null },
    promoInput: "",
    placing: false,
    lastPlaced: null,
    selectedOrder: null,
    cancelled: new Set(),
    newOrders: [],
  };
  const listeners = new Set<() => void>();
  const set = (patch: Partial<ShopState>) => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };

  // A logical clock: tells whether a change was made before or after an error appeared.
  let clock = 0;
  const tick = () => ++clock;

  /** The errors once a change made at `madeAt` is answered: it ends the errors that were there when it was made. */
  function answered(slots: Slot[], madeAt: number, failed?: { slot: Slot; message: string }) {
    const errors = { ...state.errors };
    for (const slot of slots) {
      const error = errors[slot];
      if (error && error.at < madeAt) errors[slot] = null;
    }
    if (failed) errors[failed.slot] = { message: failed.message, at: tick() };
    return errors;
  }

  // Loading the cart
  let started = false;
  function loadCart() {
    set({ cart: { status: "loading" } });
    api.fetchCart().then(
      server => set({ cart: { status: "ready", server, totalsKnown: true } }),
      (e: unknown) => set({ cart: { status: "failed", message: messageOf(e) } }),
    );
  }

  /** After an order: ask what the emptied cart costs. Any accepted change answers that too. */
  let refreshing = false;
  function refreshTotals() {
    if (refreshing || state.changes.length > 0 || state.cart.status !== "ready" || state.cart.totalsKnown) return;
    refreshing = true;
    const askedAt = tick();
    let lastChange = askedAt;
    const unsubscribe = subscribe(() => {
      for (const c of state.changes) lastChange = Math.max(lastChange, c.madeAt);
    });
    const done = () => {
      unsubscribe();
      refreshing = false;
    };
    api.fetchCart().then(
      server => {
        done();
        // A change made meanwhile may or may not be in this answer, so it can't be used.
        if (lastChange === askedAt) set({ cart: { status: "ready", server, totalsKnown: true } });
        else refreshTotals();
      },
      done, // the totals stay unknown; the next accepted change brings them
    );
  }

  // Changing the cart
  function change(
    made: Change,
    ask: () => Promise<Cart>,
    slots: Slot[],
    onAccepted?: () => Partial<ShopState>,
    onDeclined?: (message: string) => { slot: Slot; message: string } | undefined,
  ) {
    const others = () => state.changes.filter(c => c !== made);
    set({ changes: [...state.changes, made] });
    ask().then(
      // Answers come in the order the server handled the changes, so the latest is always the newest cart.
      server => set({
        cart: { status: "ready", server, totalsKnown: true },
        changes: others(),
        errors: answered(slots, made.madeAt),
        ...onAccepted?.(),
      }),
      (e: unknown) => {
        const message = messageOf(e);
        const failed = onDeclined ? onDeclined(message) : { slot: slots[0], message };
        set({ changes: others(), errors: answered(slots, made.madeAt, failed) });
        refreshTotals();
      },
    );
  }

  const shown = () =>
    state.cart.status === "ready" && canChangeCart(state) ? shownCart(state.cart.server, state.changes) : null;

  function setQuantity(line: Line) {
    change({ kind: "quantity", madeAt: tick(), line }, () => api.setQuantity(line.sku, line.qty), ["change"]);
  }

  function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  const ORDER_SLOTS: Slot[] = ["cancel", "reorder"];

  return {
    subscribe,
    getState: () => state,

    /** Loads the cart, once however often it is called. */
    start() {
      if (started) return;
      started = true;
      loadCart();
    },
    retryCart() {
      if (state.cart.status === "failed") loadCart();
    },

    openTab(tab: Tab) {
      if (tab === state.tab) return;
      set({
        tab,
        selectedOrder: null,
        newOrders: [],
        errors: { ...state.errors, cancel: null, reorder: null },
      });
    },

    add({ sku, name, price, stock }: Product) {
      const cart = shown();
      if (!cart) return;
      const qty = quantityOf(cart.lines, sku) + 1;
      if (qty <= stock) setQuantity({ sku, name, price, qty });
    },
    changeLine(sku: string, by: number) {
      const line = shown()?.lines.find(l => l.sku === sku);
      if (line) setQuantity({ ...line, qty: line.qty + by });
    },
    removeLine(sku: string) {
      const line = shown()?.lines.find(l => l.sku === sku);
      if (line) setQuantity({ ...line, qty: 0 });
    },

    typePromo(promoInput: string) {
      set({ promoInput });
    },
    applyPromo() {
      const code = state.promoInput.trim();
      if (!code || !canChangeCart(state)) return;
      change({ kind: "apply", madeAt: tick(), code }, () => api.applyPromo(code), ["promo"],
        () => (state.promoInput.trim() === code ? { promoInput: "" } : {}));
    },
    removePromo() {
      if (shown()?.promo.status !== "applied") return;
      change({ kind: "removePromo", madeAt: tick() }, api.removePromo, ["promo"]);
    },

    placeOrder() {
      if (!canPlaceOrder(state) || state.cart.status !== "ready") return;
      const items = state.cart.server.lines.reduce((n, l) => n + l.qty, 0);
      const madeAt = tick();
      set({ placing: true, lastPlaced: null });
      api.placeOrder().then(
        ({ id, total }) => {
          set({
            placing: false,
            lastPlaced: { id, total },
            cart: { status: "ready", server: EMPTY_CART, totalsKnown: false },
            errors: answered(["order"], madeAt),
            newOrders: state.tab === "orders" ? [{ id, items, total, status: "placed" }, ...state.newOrders] : [],
          });
          refreshTotals();
        },
        (e: unknown) => set({
          placing: false,
          errors: answered(["order"], madeAt, { slot: "order", message: messageOf(e) }),
        }),
      );
    },

    selectOrder(id: number) {
      if (id === state.selectedOrder) return;
      set({ selectedOrder: id, errors: { ...state.errors, cancel: null, reorder: null } });
    },
    cancelOrder(id: number) {
      if (state.cancelled.has(id)) return;
      const madeAt = tick();
      set({ cancelled: new Set(state.cancelled).add(id) });
      api.cancelOrder(id).then(
        () => set({ errors: answered(ORDER_SLOTS, madeAt) }),
        (e: unknown) => {
          const cancelled = new Set(state.cancelled);
          cancelled.delete(id);
          const failed = state.selectedOrder === id ? { slot: "cancel" as const, message: messageOf(e) } : undefined;
          set({ cancelled, errors: answered(ORDER_SLOTS, madeAt, failed) });
        },
      );
    },
    reorder(id: number, lines: Line[]) {
      if (!canChangeCart(state)) return;
      change({ kind: "reorder", madeAt: tick(), lines }, () => api.reorder(id), ORDER_SLOTS, undefined,
        message => (state.selectedOrder === id ? { slot: "reorder", message } : undefined));
    },
  };
}

export type Shop = ReturnType<typeof createShop>;
