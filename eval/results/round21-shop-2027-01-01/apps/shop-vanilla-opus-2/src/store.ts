import * as api from "./api.js";
import type { Cart, Line } from "./api.js";
import { messageOf } from "./dom.js";

// Orders "made" and "declined" moments, to tell whether an action was made after an error appeared.
let clock = 0;
export const tick = (): number => ++clock;

/** An error that stays until an action made after it appeared is answered. */
export class ErrorSlot {
  message: string | null = null;
  private at = 0;
  show(message: string): void { this.message = message; this.at = tick(); }
  /** An action made at `madeAt` was answered. */
  answered(madeAt: number): void { if (madeAt > this.at) this.message = null; }
  clear(): void { this.message = null; }
}

/** A change sent to the server and not answered yet. */
type Change =
  | { kind: "set"; line: Line }
  | { kind: "apply"; code: string }
  | { kind: "unpromo" }
  | { kind: "reorder"; lines: Line[] };

/** The cart as shown: the server's latest, with the unanswered changes on top. */
export type CartView = {
  lines: Line[];
  promo: string | null;
  applying: string | null;
  /** the server's amounts for exactly this cart; null while a change is unanswered */
  amounts: Pick<Cart, "subtotal" | "discount" | "delivery" | "total"> | null;
};

type Remote = { state: "loading" } | { state: "failed"; message: string } | { state: "ready"; cart: Cart };

const EMPTY: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

function setLine(lines: Line[], line: Line): Line[] {
  if (line.qty <= 0) return lines.filter(l => l.sku !== line.sku);
  if (!lines.some(l => l.sku === line.sku)) return [...lines, line];
  return lines.map(l => (l.sku === line.sku ? { ...l, qty: line.qty } : l));
}

export class Store {
  remote: Remote = { state: "loading" };
  placing = false;
  placed: { id: number; total: number } | null = null;
  readonly changeError = new ErrorSlot();
  readonly promoError = new ErrorSlot();
  readonly orderError = new ErrorSlot();
  /** Orders whose cancel is unanswered or accepted. Outlives the orders page, whose next list may predate the cancel. */
  private readonly cancelled = new Set<number>();
  private changes: Change[] = [];

  constructor(private readonly changed: () => void) {}

  loadCart(): void {
    this.remote = { state: "loading" };
    this.changed();
    api.fetchCart().then(
      cart => { this.remote = { state: "ready", cart }; this.changed(); },
      e => { this.remote = { state: "failed", message: messageOf(e) }; this.changed(); },
    );
  }

  /** null until the cart has loaded */
  get cart(): CartView | null {
    if (this.remote.state !== "ready") return null;
    const { cart } = this.remote;
    let { lines, promo } = cart;
    let applying: string | null = null;
    for (const c of this.changes) {
      if (c.kind === "set") lines = setLine(lines, c.line);
      else if (c.kind === "apply") applying = c.code;
      else if (c.kind === "unpromo") promo = applying = null;
      else for (const l of c.lines) lines = setLine(lines, { ...l, qty: l.qty + (lines.find(x => x.sku === l.sku)?.qty ?? 0) });
    }
    return { lines, promo, applying, amounts: this.changes.length ? null : cart };
  }

  get canChange(): boolean { return this.remote.state === "ready" && !this.placing; }
  get canOrder(): boolean {
    const cart = this.cart;
    return this.canChange && !!cart?.amounts && cart.lines.length > 0;
  }

  qtyOf(sku: string): number { return this.cart?.lines.find(l => l.sku === sku)?.qty ?? 0; }

  /** Changes the quantity as shown by `by`. */
  changeBy(item: { sku: string; name: string; price: number }, by: number): void {
    this.setQuantity(item, this.qtyOf(item.sku) + by);
  }

  setQuantity({ sku, name, price }: { sku: string; name: string; price: number }, qty: number): void {
    if (!this.canChange) return;
    this.send({ kind: "set", line: { sku, name, price, qty } }, () => api.setQuantity(sku, qty), this.changeError);
  }

  applyPromo(code: string, accepted: () => void): void {
    if (!this.canChange) return;
    this.send({ kind: "apply", code }, () => api.applyPromo(code), this.promoError, accepted);
  }

  removePromo(): void {
    if (!this.canChange) return;
    this.send({ kind: "unpromo" }, () => api.removePromo(), this.promoError);
  }

  reorder(id: number, lines: Line[], accepted: () => void, declined: (message: string) => void): void {
    if (!this.canChange) return;
    this.send({ kind: "reorder", lines }, () => api.reorder(id), null, accepted, declined);
  }

  placeOrder(): void {
    if (!this.canOrder) return;
    const madeAt = tick();
    this.placing = true;
    this.placed = null;
    api.placeOrder().then(
      order => {
        this.placing = false;
        this.placed = order;
        this.remote = { state: "ready", cart: EMPTY };
        this.orderError.answered(madeAt);
        this.changed();
      },
      e => {
        this.placing = false;
        this.orderError.show(messageOf(e));
        this.changed();
      },
    );
    this.changed();
  }

  isCancelled(id: number): boolean { return this.cancelled.has(id); }

  cancelOrder(id: number, accepted: () => void, declined: (message: string) => void): void {
    this.cancelled.add(id);
    api.cancelOrder(id).then(
      () => { accepted(); this.changed(); },
      e => { this.cancelled.delete(id); declined(messageOf(e)); this.changed(); },
    );
    this.changed();
  }

  /**
   * Shows `change` now and sends it. Answers arrive in the order the server handled the changes, so the latest
   * answer is always the server's cart; the changes still unanswered go on top of it. A decline just drops its own.
   */
  private send(change: Change, call: () => Promise<Cart>, error: ErrorSlot | null, accepted?: () => void, declined?: (message: string) => void): void {
    const madeAt = tick();
    const drop = () => { this.changes = this.changes.filter(c => c !== change); };
    this.changes = [...this.changes, change];
    call().then(
      cart => {
        drop();
        this.remote = { state: "ready", cart };
        error?.answered(madeAt);
        accepted?.();
        this.changed();
      },
      e => {
        drop();
        error?.show(messageOf(e));
        declined?.(messageOf(e));
        this.changed();
      },
    );
    this.changed();
  }
}
