// The cart, which belongs to the whole app. The server's last answer is kept in `server`; every change the
// app has asked for but the server has not answered yet is kept in `ops` and shown on top of that answer.
import { applyPromo, fetchCart, placeOrder, removePromo, reorder, setQuantity } from "./api.js";
import type { Cart, Line } from "./api.js";
import { usd } from "./dom";

export interface Page {
  el: HTMLElement;
  destroy(): void;
}

export type Promo = { kind: "none" } | { kind: "applying"; code: string } | { kind: "applied"; code: string };

/** a change the server has not answered yet */
type Op =
  | { id: number; kind: "qty"; sku: string; name: string; price: number; qty: number }
  | { id: number; kind: "promo"; code: string | null }
  | { id: number; kind: "reorder"; lines: Line[] };

const EMPTY_CART: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export class Store {
  /** the server's cart as it last answered; null until it has loaded */
  server: Cart | null = null;
  /** why the cart failed to load, if it did */
  loadError: string | null = null;
  changeError: string | null = null;
  promoError: string | null = null;
  promoInput = "";
  placing = false;
  orderStatus: string | null = null;
  orderError: string | null = null;

  private loading = false;
  private ops: Op[] = [];
  private seq = 0;
  /** the sequence number at the last declined change; later changes clear the error when accepted */
  private changeErrorAt = 0;
  private listeners = new Set<() => void>();

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit(): void {
    for (const fn of [...this.listeners]) fn();
  }

  /** true once the cart has loaded */
  get loaded(): boolean {
    return this.server !== null;
  }

  /** true while a change is waiting for the server, so the amounts shown are not known yet */
  get busy(): boolean {
    return this.ops.length > 0;
  }

  /** true while nothing may change the cart: not loaded, or an order is being placed */
  get locked(): boolean {
    return this.server === null || this.placing;
  }

  start(): void {
    this.loadCart();
  }

  retryCart(): void {
    if (!this.loading && this.server === null) this.loadCart();
  }

  private loadCart(): void {
    this.loading = true;
    this.loadError = null;
    this.emit();
    fetchCart().then(
      cart => {
        this.loading = false;
        this.server = cart;
        this.emit();
      },
      e => {
        this.loading = false;
        this.loadError = errorText(e);
        this.emit();
      },
    );
  }

  /** the lines as shown on screen: the server's cart with the waiting changes applied */
  shownLines(): Line[] {
    const lines: Line[] = (this.server?.lines ?? []).map(l => ({ ...l }));
    for (const op of this.ops) {
      if (op.kind === "qty") {
        put(lines, op.sku, op.name, op.price, op.qty);
      } else if (op.kind === "reorder") {
        for (const l of op.lines) put(lines, l.sku, l.name, l.price, qtyIn(lines, l.sku) + l.qty);
      }
    }
    return lines;
  }

  shownQty(sku: string): number {
    return qtyIn(this.shownLines(), sku);
  }

  shownCount(): number {
    return this.shownLines().reduce((n, l) => n + l.qty, 0);
  }

  /** the promo as shown on screen */
  shownPromo(): Promo {
    for (let i = this.ops.length - 1; i >= 0; i--) {
      const op = this.ops[i];
      if (op.kind === "promo") return op.code === null ? { kind: "none" } : { kind: "applying", code: op.code };
    }
    const code = this.server?.promo ?? null;
    return code ? { kind: "applied", code } : { kind: "none" };
  }

  private settle(id: number): void {
    this.ops = this.ops.filter(o => o.id !== id);
  }

  /** set a product's quantity in the cart: `qty` 0 takes it out */
  change(line: { sku: string; name: string; price: number }, qty: number): void {
    if (this.locked) return;
    const op: Op = { id: ++this.seq, kind: "qty", sku: line.sku, name: line.name, price: line.price, qty };
    this.ops.push(op);
    this.emit();
    setQuantity(line.sku, qty).then(
      cart => {
        this.settle(op.id);
        this.server = cart;
        if (op.id > this.changeErrorAt) this.changeError = null;
        this.emit();
      },
      e => {
        this.settle(op.id);
        this.changeError = `change error: ${errorText(e)}`;
        this.changeErrorAt = ++this.seq;
        this.emit();
      },
    );
  }

  /** apply the code typed into the promo input */
  applyCode(typed: string): void {
    const code = typed.trim();
    this.promoInput = typed;
    if (this.locked || code === "") {
      this.emit();
      return;
    }
    const op: Op = { id: ++this.seq, kind: "promo", code };
    this.ops.push(op);
    this.promoError = null;
    this.emit();
    applyPromo(code).then(
      cart => {
        this.settle(op.id);
        this.server = cart;
        if (this.promoInput === typed) this.promoInput = "";
        this.emit();
      },
      e => {
        this.settle(op.id);
        this.promoError = `promo error: ${errorText(e)}`;
        this.emit();
      },
    );
  }

  removeCode(): void {
    if (this.locked) return;
    const op: Op = { id: ++this.seq, kind: "promo", code: null };
    this.ops.push(op);
    this.promoError = null;
    this.emit();
    removePromo().then(
      cart => {
        this.settle(op.id);
        this.server = cart;
        this.emit();
      },
      e => {
        this.settle(op.id);
        this.promoError = `promo error: ${errorText(e)}`;
        this.emit();
      },
    );
  }

  order(): void {
    if (this.server === null || this.server.lines.length === 0 || this.locked || this.busy) return;
    this.placing = true;
    this.orderError = null;
    this.orderStatus = "placing order…";
    this.emit();
    placeOrder().then(
      res => {
        this.placing = false;
        this.server = { ...EMPTY_CART };
        this.orderStatus = `order #${res.id} placed · ${usd(res.total)}`;
        this.emit();
      },
      e => {
        this.placing = false;
        this.orderStatus = null;
        this.orderError = `order error: ${errorText(e)}`;
        this.emit();
      },
    );
  }

  /** add an order's lines to the cart; resolves to the error message, or null when accepted */
  reorder(id: number, lines: Line[]): Promise<string | null> {
    if (this.locked) return Promise.resolve(null);
    const op: Op = { id: ++this.seq, kind: "reorder", lines: lines.map(l => ({ ...l })) };
    this.ops.push(op);
    this.emit();
    return reorder(id).then(
      cart => {
        this.settle(op.id);
        this.server = cart;
        this.emit();
        return null;
      },
      e => {
        this.settle(op.id);
        this.emit();
        return errorText(e);
      },
    );
  }
}

function qtyIn(lines: Line[], sku: string): number {
  return lines.find(l => l.sku === sku)?.qty ?? 0;
}

function put(lines: Line[], sku: string, name: string, price: number, qty: number): void {
  const i = lines.findIndex(l => l.sku === sku);
  if (qty <= 0) {
    if (i >= 0) lines.splice(i, 1);
  } else if (i >= 0) {
    lines[i] = { ...lines[i], qty };
  } else {
    lines.push({ sku, name, price, qty });
  }
}
