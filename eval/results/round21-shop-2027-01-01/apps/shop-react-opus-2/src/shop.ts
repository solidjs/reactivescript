import { applyPromo, cancelOrder, fetchCart, placeOrder, removePromo, reorder, setQuantity } from "./api.js";
import type { Cart, Line } from "./api.js";
import { EMPTY_CART, quantityOf, showCart } from "./cart.js";
import type { Change } from "./cart.js";

export type Tab = "shop" | "cart" | "orders";

/** A decline, with the id of the last request made before it: only later requests can clear it. */
type Declined = { message: string; after: number };

/** What outlives a page: the cart, the requests in the air and what came of them. */
export type ShopState = {
  tab: Tab;
  cart: { status: "loading" } | { status: "error"; message: string } | { status: "ready"; server: Cart };
  changes: Change[];
  changeError: Declined | null;
  promoDraft: string;
  promoError: Declined | null;
  order: { status: "none" } | { status: "placing" } | { status: "placed"; id: number; total: number } | { status: "declined"; message: string };
  selectedOrder: number | null;
  /** orders whose cancellation is unanswered, and those the server has cancelled */
  cancelling: number[];
  cancelled: number[];
  /** about the selected order */
  orderError: (Declined & { kind: "cancel" | "reorder" }) | null;
};

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The cart as shown, or null while there is none. */
export const shownCart = (s: ShopState) => (s.cart.status === "ready" ? showCart(s.cart.server, s.changes) : null);

export const canChangeCart = (s: ShopState) => s.cart.status === "ready" && s.order.status !== "placing";

export const canPlaceOrder = (s: ShopState) => {
  const cart = shownCart(s);
  return canChangeCart(s) && cart !== null && cart.lines.length > 0 && cart.totals !== null;
};

export type Shop = ReturnType<typeof createShop>;

export function createShop() {
  let state: ShopState = {
    tab: "shop",
    cart: { status: "loading" },
    changes: [],
    changeError: null,
    promoDraft: "",
    promoError: null,
    order: { status: "none" },
    selectedOrder: null,
    cancelling: [],
    cancelled: [],
    orderError: null,
  };
  let started = false;
  let lastId = 0;
  const listeners = new Set<() => void>();

  function set(patch: Partial<ShopState>) {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  }

  const declined = (error: unknown): Declined => ({ message: messageOf(error), after: lastId });
  /** what is left of an error once request `id` is accepted */
  const cleared = <E extends Declined>(error: E | null, id: number) => (error && id > error.after ? null : error);

  function loadCart() {
    set({ cart: { status: "loading" } });
    fetchCart().then(
      server => set({ cart: { status: "ready", server } }),
      (error: unknown) => set({ cart: { status: "error", message: messageOf(error) } }),
    );
  }

  /** Shows a change at once; `accepted` and `refused` say what else its answer changes. */
  function send(
    change: Change,
    request: Promise<Cart>,
    accepted: () => Partial<ShopState>,
    refused: (error: unknown) => Partial<ShopState>,
  ) {
    const others = () => state.changes.filter(c => c.id !== change.id);
    set({ changes: [...state.changes, change] });
    request.then(
      server => set({ cart: { status: "ready", server }, changes: others(), ...accepted() }),
      (error: unknown) => set({ changes: others(), ...refused(error) }),
    );
  }

  /** An order's error shows only beside that order. */
  const orderDeclined = (kind: "cancel" | "reorder", orderId: number, error: unknown): Partial<ShopState> =>
    state.selectedOrder === orderId ? { orderError: { kind, ...declined(error) } } : {};

  function changeQuantity(product: Omit<Line, "qty">, next: (shown: number) => number) {
    const cart = shownCart(state);
    if (!cart || !canChangeCart(state)) return;
    const { sku, name, price } = product;
    const id = ++lastId;
    const qty = Math.max(0, next(quantityOf(cart.lines, sku)));
    send(
      { id, kind: "quantity", sku, name, price, qty },
      setQuantity(sku, qty),
      () => ({ changeError: cleared(state.changeError, id) }),
      error => ({ changeError: declined(error) }),
    );
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    /** Loads the cart, once however often it is called. */
    start() {
      if (started) return;
      started = true;
      loadCart();
    },
    retryCart() {
      if (state.cart.status === "error") loadCart();
    },

    openTab(tab: Tab) {
      if (tab !== state.tab) set({ tab, selectedOrder: null, orderError: null });
    },

    addOne: (product: Omit<Line, "qty">) => changeQuantity(product, qty => qty + 1),
    takeOne: (product: Omit<Line, "qty">) => changeQuantity(product, qty => qty - 1),
    removeLine: (product: Omit<Line, "qty">) => changeQuantity(product, () => 0),

    typePromo: (promoDraft: string) => set({ promoDraft }),
    applyPromo() {
      const code = state.promoDraft.trim();
      if (!code || !canChangeCart(state)) return;
      const id = ++lastId;
      send(
        { id, kind: "apply", code },
        applyPromo(code),
        () => ({
          promoError: cleared(state.promoError, id),
          promoDraft: state.promoDraft.trim() === code ? "" : state.promoDraft,
        }),
        error => ({ promoError: declined(error) }),
      );
    },
    removePromo() {
      if (!canChangeCart(state)) return;
      const id = ++lastId;
      send(
        { id, kind: "remove" },
        removePromo(),
        () => ({ promoError: cleared(state.promoError, id) }),
        error => ({ promoError: declined(error) }),
      );
    },

    placeOrder() {
      if (!canPlaceOrder(state)) return;
      set({ order: { status: "placing" } });
      placeOrder().then(
        ({ id, total }) => set({ cart: { status: "ready", server: EMPTY_CART }, order: { status: "placed", id, total } }),
        (error: unknown) => set({ order: { status: "declined", message: messageOf(error) } }),
      );
    },

    selectOrder(id: number) {
      if (id !== state.selectedOrder) set({ selectedOrder: id, orderError: null });
    },
    cancelOrder(orderId: number) {
      if (state.cancelling.includes(orderId) || state.cancelled.includes(orderId)) return;
      const id = ++lastId;
      const others = () => state.cancelling.filter(o => o !== orderId);
      set({ cancelling: [...state.cancelling, orderId] });
      cancelOrder(orderId).then(
        () => set({ cancelling: others(), cancelled: [...state.cancelled, orderId], orderError: cleared(state.orderError, id) }),
        (error: unknown) => set({ cancelling: others(), ...orderDeclined("cancel", orderId, error) }),
      );
    },
    reorder(orderId: number, lines: Line[]) {
      if (!canChangeCart(state)) return;
      const id = ++lastId;
      send(
        { id, kind: "reorder", orderId, lines },
        reorder(orderId),
        () => ({ orderError: cleared(state.orderError, id) }),
        error => orderDeclined("reorder", orderId, error),
      );
    },
  };
}
