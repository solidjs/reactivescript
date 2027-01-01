// The state that outlives a page: the cart and its unanswered changes, and the cancellations of orders.
import { createContext, useContext, useSyncExternalStore } from "react";
import * as api from "./api.js";
import type { Cart, Line } from "./api.js";

export type Tab = "shop" | "cart" | "orders";
type Item = Omit<Line, "qty">;

/** A change sent to the server and not answered yet. */
type Change =
  | { kind: "quantity"; item: Item; qty: number }
  | { kind: "reorder"; lines: Line[] }
  | { kind: "apply"; code: string }
  | { kind: "remove" };

type CartState =
  | { status: "loading" }
  | { status: "failed"; message: string }
  // `server` is the last cart the server answered; `waiting` are the changes in the air, in the order they were made
  | { status: "ready"; server: Cart; waiting: readonly Change[] };

export type State = {
  tab: Tab;
  cart: CartState;
  changeError: string | null;
  promoInput: string;
  promoError: string | null;
  placing: boolean;
  placed: { id: number; total: number } | null;
  orderError: string | null;
  /** how many orders were placed since the app opened: an orders list asked before the last one is out of date */
  ordersPlaced: number;
  /** orders cancelled here, whether the server has confirmed it yet or not */
  cancelled: ReadonlySet<number>;
  selected: number | null;
  cancelError: string | null;
  reorderError: string | null;
};

const initial: State = {
  tab: "shop",
  cart: { status: "loading" },
  changeError: null,
  promoInput: "",
  promoError: null,
  placing: false,
  placed: null,
  orderError: null,
  ordersPlaced: 0,
  cancelled: new Set(),
  selected: null,
  cancelError: null,
  reorderError: null,
};

const EMPTY: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

function withQuantity(lines: Line[], item: Item, next: (qty: number) => number): Line[] {
  const held = lines.find(l => l.sku === item.sku);
  const qty = next(held?.qty ?? 0);
  if (qty <= 0) return lines.filter(l => l !== held);
  if (held) return lines.map(l => (l === held ? { ...l, qty } : l));
  return [...lines, { sku: item.sku, name: item.name, price: item.price, qty }];
}

/** The cart as shown: the server's last answer with the unanswered changes made on top. */
export function shownCart({ cart }: State) {
  if (cart.status !== "ready") return null;
  const { server, waiting } = cart;
  let lines = server.lines;
  let promo = server.promo;
  let applying: string | null = null;
  for (const change of waiting) {
    switch (change.kind) {
      case "quantity":
        lines = withQuantity(lines, change.item, () => change.qty);
        break;
      case "reorder":
        for (const line of change.lines) lines = withQuantity(lines, line, qty => qty + line.qty);
        break;
      case "apply":
        applying = change.code;
        break;
      case "remove":
        promo = applying = null;
        break;
    }
  }
  return {
    lines,
    promo,
    applying,
    count: lines.reduce((n, l) => n + l.qty, 0),
    /** the server's amounts, or null while they are not those of the cart on screen */
    amounts: waiting.length ? null : server,
  };
}

/** Whether the cart may be changed now. */
export const canChange = (s: State) => s.cart.status === "ready" && !s.placing;

export function createShop() {
  let state = initial;
  let started = false;
  const listeners = new Set<() => void>();
  const set = (patch: Partial<State>) => {
    state = { ...state, ...patch };
    listeners.forEach(l => l());
  };

  const loadCart = () => {
    set({ cart: { status: "loading" } });
    api.fetchCart().then(
      server => set({ cart: { status: "ready", server, waiting: [] } }),
      e => set({ cart: { status: "failed", message: messageOf(e) } }),
    );
  };

  /**
   * Shows a change at once and settles it when the server answers. Answers arrive in the order the server handled the
   * changes, so the latest one is always the server's cart. `cleared` takes away the error of an earlier change:
   * clearing it here, not on the answer, keeps an older change's answer from hiding a newer error.
   */
  const change = (made: Change, send: () => Promise<Cart>, on: {
    cleared: Partial<State>; accepted?: () => Partial<State>; declined: (message: string) => Partial<State>;
  }) => {
    if (state.cart.status !== "ready" || state.placing) return;
    set({ ...on.cleared, cart: { ...state.cart, waiting: [...state.cart.waiting, made] } });
    const settle = (answer: Cart | null, patch: Partial<State> = {}) => {
      if (state.cart.status !== "ready") return;
      const { server, waiting } = state.cart;
      set({ ...patch, cart: { status: "ready", server: answer ?? server, waiting: waiting.filter(c => c !== made) } });
    };
    send().then(
      cart => settle(cart, on.accepted?.()),
      e => settle(null, on.declined(messageOf(e))),
    );
  };

  return {
    get: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },

    /** Loads the cart, once however often the app's effect runs. */
    start() {
      if (started) return;
      started = true;
      loadCart();
    },
    retryCart() {
      if (state.cart.status === "failed") loadCart();
    },

    openTab(tab: Tab) {
      if (tab !== state.tab) set({ tab, selected: null, cancelError: null, reorderError: null });
    },

    setQuantity({ sku, name, price }: Item, qty: number) {
      change({ kind: "quantity", item: { sku, name, price }, qty }, () => api.setQuantity(sku, qty), {
        cleared: { changeError: null },
        declined: changeError => ({ changeError }),
      });
    },

    typePromo: (promoInput: string) => set({ promoInput }),
    applyPromo() {
      const code = state.promoInput.trim();
      if (!code) return;
      change({ kind: "apply", code }, () => api.applyPromo(code), {
        cleared: { promoError: null },
        accepted: () => (state.promoInput.trim() === code ? { promoInput: "" } : {}),
        declined: promoError => ({ promoError }),
      });
    },
    removePromo() {
      change({ kind: "remove" }, api.removePromo, {
        cleared: { promoError: null },
        declined: promoError => ({ promoError }),
      });
    },

    placeOrder() {
      const cart = shownCart(state);
      if (!canChange(state) || !cart?.amounts || !cart.lines.length) return;
      set({ placing: true, placed: null, orderError: null });
      api.placeOrder().then(
        placed => set({
          placing: false, placed, ordersPlaced: state.ordersPlaced + 1,
          cart: { status: "ready", server: EMPTY, waiting: [] },
        }),
        e => set({ placing: false, orderError: messageOf(e) }),
      );
    },

    selectOrder(id: number) {
      if (id !== state.selected) set({ selected: id, cancelError: null, reorderError: null });
    },
    cancelOrder(id: number) {
      if (state.cancelled.has(id)) return;
      set({ cancelled: new Set(state.cancelled).add(id), cancelError: null, reorderError: null });
      // An accepted cancellation stays in `cancelled`: a list asked before it may still say `placed`.
      api.cancelOrder(id).catch((e: unknown) => {
        const cancelled = new Set(state.cancelled);
        cancelled.delete(id);
        set(state.selected === id ? { cancelled, cancelError: messageOf(e) } : { cancelled });
      });
    },
    reorder(id: number, lines: Line[]) {
      change({ kind: "reorder", lines }, () => api.reorder(id), {
        cleared: { cancelError: null, reorderError: null },
        declined: reorderError => (state.selected === id ? { reorderError } : {}),
      });
    },
  };
}

export type Shop = ReturnType<typeof createShop>;
export const ShopContext = createContext<Shop | null>(null);

export function useShop(): [State, Shop] {
  const shop = useContext(ShopContext);
  if (!shop) throw new Error("useShop needs a ShopContext");
  return [useSyncExternalStore(shop.subscribe, shop.get), shop];
}
