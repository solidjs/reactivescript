import * as api from "./api.js";
import type { Aisle, Cart, Line, Order, Product } from "./api.js";
import { EMPTY_CART, quantityOf, showCart } from "./cart.js";
import type { CartChange } from "./cart.js";

export type Page = "shop" | "cart" | "orders";
export type Loadable<T> = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: T };

export type State = {
  page: Page;

  /** The server's last answer. Nothing is ever written into it locally, except emptying it once an order is placed. */
  cart: Loadable<Cart>;
  /** False when `cart`'s amounts did not come from the server (just after an order emptied it). */
  amountsKnown: boolean;
  /** Changes in the air, in the order they were made. */
  pending: readonly CartChange[];
  changeError: string | null;

  promoInput: string;
  promoError: string | null;

  placing: boolean;
  placed: { id: number; total: number } | null;
  orderError: string | null;

  aisle: Aisle;
  products: Loadable<Product[]>;

  orders: Loadable<Order[]>;
  selected: number | null;
  detail: Loadable<Line[]>;
  cancelError: string | null;
  reorderError: string | null;
  /** Orders whose cancel is in the air or accepted. Kept across pages: a list read earlier may not know of it. */
  cancelled: ReadonlySet<number>;
};

const LOADING = { status: "loading" } as const;
const SHOP_START = { aisle: "fruit", products: LOADING } as const;
const ORDERS_START = { orders: LOADING, selected: null, detail: LOADING, cancelError: null, reorderError: null } as const;
const RESYNC_DELAY = 3000;

const INITIAL: State = {
  page: "shop",
  cart: LOADING,
  amountsKnown: true,
  pending: [],
  changeError: null,
  promoInput: "",
  promoError: null,
  placing: false,
  placed: null,
  orderError: null,
  ...SHOP_START,
  ...ORDERS_START,
  cancelled: new Set(),
};

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const canChangeCart = (s: State) => s.cart.status === "ready" && !s.placing;
export const isUpdating = (s: State) => s.pending.length > 0 || !s.amountsKnown;
export const canPlaceOrder = (s: State) =>
  s.cart.status === "ready" && s.cart.data.lines.length > 0 && !isUpdating(s) && !s.placing;
export const statusOf = (s: State, order: Order) => (s.cancelled.has(order.id) ? "cancelled" : order.status);
export const shownLines = (s: State) => (s.cart.status === "ready" ? showCart(s.cart.data, s.pending).lines : []);

export function createStore() {
  let state = INITIAL;
  let started = false;
  const listeners = new Set<() => void>();
  // The latest ask of each kind; an answer to an older one is ignored.
  const latest = { cart: 0, products: 0, orders: 0, detail: 0 };

  function set(patch: Partial<State>) {
    state = { ...state, ...patch };
    listeners.forEach(l => l());
  }

  /** Runs an ask, and hands over its answer unless a newer ask (or leaving the page) replaced it. */
  function ask<T>(kind: keyof typeof latest, call: Promise<T>, done: (data: T) => void, failed: (message: string) => void) {
    const id = ++latest[kind];
    call.then(
      data => { if (latest[kind] === id) done(data); },
      (e: unknown) => { if (latest[kind] === id) failed(messageOf(e)); },
    );
  }

  // Loading

  function loadCart() {
    set({ cart: LOADING });
    ask("cart", api.fetchCart(),
      data => set({ cart: { status: "ready", data }, amountsKnown: true }),
      message => set({ cart: { status: "error", message } }));
  }

  /** Gets the server's amounts when we have none and no change in the air will bring them. */
  function syncCart() {
    if (state.amountsKnown || state.pending.length > 0) return;
    ask("cart", api.fetchCart(),
      data => set({ cart: { status: "ready", data }, amountsKnown: true }),
      () => { setTimeout(syncCart, RESYNC_DELAY); });
  }

  function loadProducts(aisle: Aisle) {
    set({ aisle, products: LOADING });
    ask("products", api.fetchProducts(aisle),
      data => set({ products: { status: "ready", data } }),
      message => set({ products: { status: "error", message } }));
  }

  /** Asks the orders; a list already on screen stays until the answer, and if it fails. */
  function loadOrders() {
    ask("orders", api.fetchOrders(),
      data => set({ orders: { status: "ready", data } }),
      message => { if (state.orders.status !== "ready") set({ orders: { status: "error", message } }); });
  }

  // Cart changes

  /**
   * Shows `change` at once and sends it. The server answers in the order it handled the changes, so the last answer
   * is always its newest cart; the changes still in the air are shown on top of it.
   */
  function send(change: CartChange, call: Promise<Cart>, accepted: () => Partial<State>, declined: (message: string) => Partial<State>) {
    latest.cart++; // a cart read asked before this change may or may not include it
    set({ pending: [...state.pending, change] });
    const rest = () => state.pending.filter(c => c !== change);
    call.then(
      data => set({ cart: { status: "ready", data }, amountsKnown: true, pending: rest(), ...accepted() }),
      (e: unknown) => {
        set({ pending: rest(), ...declined(messageOf(e)) });
        syncCart();
      },
    );
  }

  // Each kind of error is cleared when a later action of its kind is made. An action made before the error arrived
  // leaves it alone when it is accepted.
  function changeQuantity(item: Omit<Line, "qty">, qty: number) {
    set({ changeError: null });
    send({ kind: "quantity", item, qty }, api.setQuantity(item.sku, qty), () => ({}), changeError => ({ changeError }));
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getState: () => state,

    /** Loads what the app opens with; safe to call more than once. */
    start() {
      if (started) return;
      started = true;
      loadCart();
      loadProducts(state.aisle);
    },

    openPage(page: Page) {
      if (page === state.page) return;
      latest.products++;
      latest.orders++;
      latest.detail++;
      set({ page, ...SHOP_START, ...ORDERS_START });
      if (page === "shop") loadProducts(state.aisle);
      if (page === "orders") loadOrders();
    },

    retryCart: loadCart,

    // Shop page
    chooseAisle(aisle: Aisle) {
      if (aisle !== state.aisle || state.products.status === "error") loadProducts(aisle);
    },
    retryProducts() { loadProducts(state.aisle); },
    add(product: Product) {
      const qty = quantityOf(shownLines(state), product.sku);
      if (canChangeCart(state) && qty < product.stock) changeQuantity(product, qty + 1);
    },

    // Cart page
    /** Adds `by` to a line's quantity as shown. */
    step(sku: string, by: 1 | -1) {
      const line = shownLines(state).find(l => l.sku === sku);
      if (canChangeCart(state) && line) changeQuantity(line, line.qty + by);
    },
    remove(sku: string) {
      const line = shownLines(state).find(l => l.sku === sku);
      if (canChangeCart(state) && line) changeQuantity(line, 0);
    },
    typePromo(promoInput: string) { set({ promoInput }); },
    applyPromo() {
      const code = state.promoInput.trim();
      if (!code || !canChangeCart(state)) return;
      set({ promoError: null });
      send({ kind: "apply", code }, api.applyPromo(code),
        () => (state.promoInput.trim() === code ? { promoInput: "" } : {}),
        promoError => ({ promoError }));
    },
    removePromo() {
      if (!canChangeCart(state)) return;
      set({ promoError: null });
      send({ kind: "removePromo" }, api.removePromo(), () => ({}), promoError => ({ promoError }));
    },
    placeOrder() {
      if (!canPlaceOrder(state)) return;
      set({ placing: true, placed: null, orderError: null });
      api.placeOrder().then(
        placed => {
          set({ placing: false, placed, cart: { status: "ready", data: EMPTY_CART }, amountsKnown: false });
          syncCart();
          if (state.page === "orders") loadOrders(); // the list on screen lacks the new order
        },
        (e: unknown) => set({ placing: false, orderError: messageOf(e) }),
      );
    },

    // Orders page
    selectOrder(id: number) {
      if (id === state.selected && state.detail.status !== "error") return;
      if (id !== state.selected) set({ cancelError: null, reorderError: null });
      set({ selected: id, detail: LOADING });
      ask("detail", api.fetchOrder(id),
        order => set({ detail: { status: "ready", data: order.lines } }),
        message => set({ detail: { status: "error", message } }));
    },
    cancelOrder(id: number) {
      if (state.cancelled.has(id)) return;
      set({ cancelled: new Set(state.cancelled).add(id), cancelError: null, reorderError: null });
      api.cancelOrder(id).catch((e: unknown) => {
        const cancelled = new Set(state.cancelled);
        cancelled.delete(id);
        set({ cancelled, ...(state.selected === id ? { cancelError: messageOf(e) } : {}) });
      });
    },
    reorder(id: number) {
      if (!canChangeCart(state) || state.selected !== id || state.detail.status !== "ready") return;
      set({ cancelError: null, reorderError: null });
      send({ kind: "reorder", lines: state.detail.data }, api.reorder(id),
        () => ({}),
        reorderError => (state.selected === id ? { reorderError } : {}));
    },
  };
}

export type Store = ReturnType<typeof createStore>;
