// The cart: the app's, kept for as long as the app runs and shown by every page. `server` is the server's last answer
// (every change answers the whole cart); `inAir` are the changes the server hasn't answered, in the order they were
// made. What the pages show is the server's cart with those laid over it, so an answer that lands while another change
// is out never takes that change back, and a declined change just leaves the list.
import * as api from "./api";
import type { Cart, Line } from "./api";
import { errorMessage } from "./dom";

export type Change =
  | { kind: "qty"; sku: string; name: string; price: number; qty: number }
  | { kind: "promo"; code: string }
  | { kind: "unpromo" }
  | { kind: "reorder"; id: number; lines: Line[] };

export const usd = (c: number) => `$${(c / 100).toFixed(2)}`;

type Load = { status: "loading" } | { status: "error"; message: string } | { status: "ok" };

class CartStore {
  load: Load = { status: "loading" };
  server: Cart | null = null;
  inAir: Change[] = [];
  placing = false;
  changeError = "";
  promoError = "";
  orderError = "";
  placed: { id: number; total: number } | null = null;
  private listeners = new Set<() => void>();

  /** call `fn` after every change; returns the unsubscribe */
  subscribe(fn: () => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private emit() { for (const fn of this.listeners) fn(); }

  async fetch() {
    this.load = { status: "loading" };
    this.emit();
    try {
      this.server = await api.fetchCart();
      this.load = { status: "ok" };
    } catch (e) {
      this.load = { status: "error", message: errorMessage(e) };
    }
    this.emit();
  }

  get lines(): Line[] {
    let lines = this.server?.lines ?? [];
    for (const c of this.inAir) lines = layOver(lines, c);
    return lines;
  }
  get promo(): string | null {
    let promo = this.server?.promo ?? null;
    for (const c of this.inAir) if (c.kind === "promo") promo = c.code; else if (c.kind === "unpromo") promo = null;
    return promo;
  }
  get applying(): string | null {
    let code: string | null = null;
    for (const c of this.inAir) if (c.kind === "promo") code = c.code; else if (c.kind === "unpromo") code = null;
    return code;
  }
  get updating() { return this.inAir.length > 0; }
  get count() { return this.lines.reduce((n, l) => n + l.qty, 0); }
  get canChange() { return this.server !== null && !this.placing; }

  /** make a change; `onError` gets a declined reorder's message (its error is the orders page's) */
  async change(c: Change, onError?: (message: string) => void): Promise<boolean> {
    if (c.kind === "qty") this.changeError = "";
    if (c.kind === "promo" || c.kind === "unpromo") this.promoError = "";
    this.inAir = [...this.inAir, c];
    this.emit();
    let ok = true;
    try {
      this.server = await send(c);
    } catch (e) {
      ok = false;
      const m = errorMessage(e);
      if (c.kind === "qty") this.changeError = m;
      else if (c.kind === "reorder") onError?.(m);
      else this.promoError = m;
    }
    this.inAir = this.inAir.filter(x => x !== c);
    this.emit();
    return ok;
  }

  async order() {
    this.placing = true;
    this.orderError = "";
    this.emit();
    try {
      this.placed = await api.placeOrder();
      // the server emptied the cart: ask it, and keep the lock until it answers
      try { this.server = await api.fetchCart(); } catch { this.server = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 }; }
    } catch (e) {
      this.orderError = errorMessage(e);
    }
    this.placing = false;
    this.emit();
  }
}

function send(c: Change): Promise<Cart> {
  switch (c.kind) {
    case "qty": return api.setQuantity(c.sku, c.qty);
    case "promo": return api.applyPromo(c.code);
    case "unpromo": return api.removePromo();
    case "reorder": return api.reorder(c.id);
  }
}

function layOver(lines: Line[], c: Change): Line[] {
  if (c.kind === "qty") {
    if (c.qty === 0) return lines.filter(l => l.sku !== c.sku);
    if (lines.some(l => l.sku === c.sku)) return lines.map(l => (l.sku === c.sku ? { ...l, qty: c.qty } : l));
    return [...lines, { sku: c.sku, name: c.name, price: c.price, qty: c.qty }];
  }
  if (c.kind === "reorder") {
    const out = lines.map(l => ({ ...l, qty: l.qty + c.lines.filter(a => a.sku === l.sku).reduce((n, a) => n + a.qty, 0) }));
    return [...out, ...c.lines.filter(a => !lines.some(l => l.sku === a.sku))];
  }
  return lines;
}

export const cart = new CartStore();
