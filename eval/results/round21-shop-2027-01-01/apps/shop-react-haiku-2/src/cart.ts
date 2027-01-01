import { createContext, useContext, useSyncExternalStore } from "react";
import {
  applyPromo as apiApplyPromo,
  fetchCart,
  placeOrder as apiPlaceOrder,
  removePromo as apiRemovePromo,
  reorder as apiReorder,
  setQuantity as apiSetQuantity,
  type Cart,
  type Line,
} from "./api.js";

/** an amount in cents as the brief writes it: `$4.50` */
export const usd = (cents: number): string => `$${(cents / 100).toFixed(2)}`;

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export const EMPTY_CART: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

export type CartLoad = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; server: Cart };

/** a change sent to the server and not answered yet; the screen shows it until the answer comes */
type Change =
  | { id: number; kind: "set"; sku: string; name: string; price: number; qty: number }
  | { id: number; kind: "add"; lines: Line[] }
  | { id: number; kind: "promo"; code: string | null };

export type CartState = {
  load: CartLoad;
  /** changes in the air, oldest first */
  changes: Change[];
  placing: boolean;
  changeError: string | null;
  /** the id of the declined quantity change that set changeError */
  changeErrorId: number;
  promoInput: string;
  promoError: string | null;
  orderStatus: string | null;
  orderError: string | null;
};

const START: CartState = {
  load: { kind: "loading" },
  changes: [],
  placing: false,
  changeError: null,
  changeErrorId: 0,
  promoInput: "",
  promoError: null,
  orderStatus: null,
  orderError: null,
};

let lastId = 0;

/** whether a button that changes the cart may be enabled */
export function canChange(s: CartState): boolean {
  return s.load.kind === "ready" && !s.placing;
}

function withQty(lines: Line[], sku: string, name: string, price: number, qty: number): Line[] {
  if (qty <= 0) return lines.filter(l => l.sku !== sku);
  if (!lines.some(l => l.sku === sku)) return [...lines, { sku, name, price, qty }];
  return lines.map(l => (l.sku === sku ? { ...l, qty } : l));
}

/** the cart lines as the screen shows them: the server's lines with the changes in the air applied */
export function shownLines(s: CartState): Line[] {
  if (s.load.kind !== "ready") return [];
  let lines = s.load.server.lines;
  for (const c of s.changes) {
    if (c.kind === "set") {
      lines = withQty(lines, c.sku, c.name, c.price, c.qty);
    } else if (c.kind === "add") {
      for (const l of c.lines) {
        const have = lines.find(x => x.sku === l.sku)?.qty ?? 0;
        lines = withQty(lines, l.sku, l.name, l.price, have + l.qty);
      }
    }
  }
  return lines;
}

export function cartCount(s: CartState): string {
  if (s.load.kind !== "ready") return "cart";
  return `cart (${shownLines(s).reduce((n, l) => n + l.qty, 0)})`;
}

export type ShownPromo = { kind: "none" } | { kind: "applied"; code: string } | { kind: "applying"; code: string };

export function shownPromo(s: CartState): ShownPromo {
  if (s.load.kind !== "ready") return { kind: "none" };
  for (let i = s.changes.length - 1; i >= 0; i--) {
    const c = s.changes[i];
    if (c.kind === "promo") return c.code === null ? { kind: "none" } : { kind: "applying", code: c.code };
  }
  return s.load.server.promo !== null ? { kind: "applied", code: s.load.server.promo } : { kind: "none" };
}

/** the cart's store: one per app, shared by every page */
export class CartStore {
  private state: CartState = START;
  private readonly listeners = new Set<() => void>();
  private started = false;

  getState = (): CartState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private update(patch: Partial<CartState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  private without(id: number): Change[] {
    return this.state.changes.filter(c => c.id !== id);
  }

  /** loads the cart once, when the app opens */
  start(): void {
    if (this.started) return;
    this.started = true;
    this.load();
  }

  retryCart(): void {
    this.load();
  }

  private load(): void {
    this.update({ load: { kind: "loading" } });
    fetchCart().then(
      server => this.update({ load: { kind: "ready", server } }),
      (e: unknown) => this.update({ load: { kind: "error", message: errorText(e) } }),
    );
  }

  setQuantity(sku: string, name: string, price: number, qty: number): void {
    if (!canChange(this.state)) return;
    const id = ++lastId;
    this.update({ changes: [...this.state.changes, { id, kind: "set", sku, name, price, qty }] });
    apiSetQuantity(sku, qty).then(
      server =>
        this.update({
          changes: this.without(id),
          load: { kind: "ready", server },
          changeError: id > this.state.changeErrorId ? null : this.state.changeError,
        }),
      (e: unknown) => this.update({ changes: this.without(id), changeError: errorText(e), changeErrorId: id }),
    );
  }

  setPromoInput(value: string): void {
    this.update({ promoInput: value });
  }

  applyPromo(): void {
    const code = this.state.promoInput.trim();
    if (!canChange(this.state) || code === "") return;
    const id = ++lastId;
    this.update({ changes: [...this.state.changes, { id, kind: "promo", code }], promoError: null });
    apiApplyPromo(code).then(
      server =>
        this.update({
          changes: this.without(id),
          load: { kind: "ready", server },
          promoInput: this.state.promoInput.trim() === code ? "" : this.state.promoInput,
        }),
      (e: unknown) => this.update({ changes: this.without(id), promoError: errorText(e) }),
    );
  }

  removePromo(): void {
    if (!canChange(this.state)) return;
    const id = ++lastId;
    this.update({ changes: [...this.state.changes, { id, kind: "promo", code: null }], promoError: null });
    apiRemovePromo().then(
      server => this.update({ changes: this.without(id), load: { kind: "ready", server } }),
      (e: unknown) => this.update({ changes: this.without(id), promoError: errorText(e) }),
    );
  }

  /** adds an order's lines to the cart; resolves with the error message, or null when accepted or not sent */
  reorder(orderId: number, lines: Line[]): Promise<string | null> {
    if (!canChange(this.state)) return Promise.resolve(null);
    const id = ++lastId;
    this.update({ changes: [...this.state.changes, { id, kind: "add", lines }] });
    return apiReorder(orderId).then(
      server => {
        this.update({ changes: this.without(id), load: { kind: "ready", server } });
        return null;
      },
      (e: unknown) => {
        this.update({ changes: this.without(id) });
        return errorText(e);
      },
    );
  }

  placeOrder(): void {
    const s = this.state;
    if (!canChange(s) || shownLines(s).length === 0 || s.changes.length > 0) return;
    this.update({ placing: true, orderStatus: null, orderError: null });
    apiPlaceOrder().then(
      ({ id, total }) =>
        this.update({
          placing: false,
          load: { kind: "ready", server: EMPTY_CART },
          orderStatus: `order #${id} placed · ${usd(total)}`,
        }),
      (e: unknown) => this.update({ placing: false, orderError: errorText(e) }),
    );
  }
}

export const CartContext = createContext<CartStore | null>(null);

export function useCartStore(): CartStore {
  const store = useContext(CartContext);
  if (store === null) throw new Error("the cart store is missing: render the pages inside App");
  return store;
}

export function useCartState(): CartState {
  const store = useCartStore();
  return useSyncExternalStore(store.subscribe, store.getState);
}
