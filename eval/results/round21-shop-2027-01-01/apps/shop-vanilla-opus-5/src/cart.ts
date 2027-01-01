// The app's one cart: the server's last answer, with the changes still waiting for the server replayed on top.
import { applyPromo, fetchCart, placeOrder, removePromo, reorder, setQuantity } from "./api.js";
import type { Cart, Line } from "./api.js";

type Item = { sku: string; name: string; price: number };
type Change =
  // `passed`: a later change to the same thing was accepted first, so this one no longer shows
  | { seq: number; kind: "set"; item: Item; qty: number; passed: boolean }
  | { seq: number; kind: "reorder"; lines: Line[] }
  | { seq: number; kind: "apply"; code: string }
  | { seq: number; kind: "remove"; passed: boolean };

/** a decline's message; `seq` tells the requests made after it (>= seq) from those made before */
export type Failure = { message: string; seq: number };
export type Shown = {
  lines: Line[];
  promo: string | null;
  applying: string | null;
  /** the server's amounts for exactly these lines and promo, or null while they are not known */
  amounts: Cart | null;
};

export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const NOTHING: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };
const RETRY_MS = 2000, RETRY_MAX_MS = 30000;

export class CartStore {
  load: { status: "loading" | "ready" } | { status: "error"; message: string } = { status: "loading" };
  changeError: Failure | null = null;
  promoError: Failure | null = null;
  orderError: string | null = null;
  promoInput = "";
  placing = false;
  placed: { id: number; total: number } | null = null;

  private base: Cart = NOTHING;
  /** the base's lines are right but its amounts are not the server's (after an order, until it is asked) */
  private amountsUnknown = false;
  private pending: Change[] = [];
  private seq = 0;
  private refreshing = false;
  private retryMs = RETRY_MS;

  constructor(private changed: () => void, private onPlaced: () => void) {}

  /** a number for a request made now; numbers grow with time */
  nextSeq(): number { return this.seq++; }
  failure(e: unknown): Failure { return { message: messageOf(e), seq: this.seq }; }

  open(): void {
    this.load = { status: "loading" };
    this.changed();
    fetchCart().then(
      cart => { this.base = cart; this.load = { status: "ready" }; this.changed(); },
      e => { this.load = { status: "error", message: messageOf(e) }; this.changed(); },
    );
  }

  get canChange(): boolean { return this.load.status === "ready" && !this.placing; }

  /** the cart as shown, or null while it has not loaded */
  get shown(): Shown | null {
    if (this.load.status !== "ready") return null;
    let lines = this.base.lines.map(l => ({ ...l }));
    let promo = this.base.promo, applying: string | null = null;
    const put = (item: Item, qty: (now: number) => number) => {
      const line = lines.find(l => l.sku === item.sku);
      const n = qty(line?.qty ?? 0);
      if (n <= 0) lines = lines.filter(l => l !== line);
      else if (line) line.qty = n;
      else lines.push({ sku: item.sku, name: item.name, price: item.price, qty: n });
    };
    for (const c of this.pending) {
      if (c.kind === "set") { if (!c.passed) put(c.item, () => c.qty); }
      else if (c.kind === "reorder") for (const l of c.lines) put(l, now => now + l.qty);
      else if (c.kind === "apply") applying = c.code;
      else if (!c.passed) { promo = null; applying = null; }
    }
    const known = !this.pending.length && !this.amountsUnknown;
    return { lines, promo, applying, amounts: known ? this.base : null };
  }

  qtyOf(sku: string): number { return this.shown?.lines.find(l => l.sku === sku)?.qty ?? 0; }

  get canOrder(): boolean {
    const cart = this.shown;
    return this.canChange && !!cart && cart.lines.length > 0 && !!cart.amounts;
  }

  /** change the quantity as shown by `by` */
  step(item: Item, by: number): void { this.set(item, Math.max(0, this.qtyOf(item.sku) + by)); }

  set(item: Item, qty: number): void {
    if (!this.canChange) return;
    const seq = this.nextSeq();
    this.send({ seq, kind: "set", item, qty, passed: false }, setQuantity(item.sku, qty),
      () => { if (this.changeError && seq >= this.changeError.seq) this.changeError = null; },
      e => { this.changeError = this.failure(e); });
  }

  apply(): void {
    const code = this.promoInput.trim();
    // A second click on a code already being applied asks nothing new.
    if (!this.canChange || !code || this.shown?.applying === code) return;
    const seq = this.nextSeq();
    this.send({ seq, kind: "apply", code }, applyPromo(code),
      () => {
        this.promoAccepted(seq);
        if (this.promoInput.trim() === code) this.promoInput = "";
      },
      e => { this.promoError = this.failure(e); });
  }

  removePromo(): void {
    if (!this.canChange) return;
    const seq = this.nextSeq();
    this.send({ seq, kind: "remove", passed: false }, removePromo(),
      () => this.promoAccepted(seq),
      e => { this.promoError = this.failure(e); });
  }

  private promoAccepted(seq: number): void {
    if (this.promoError && seq >= this.promoError.seq) this.promoError = null;
  }

  reorder(id: number, lines: Line[], accepted: (seq: number) => void, declined: (seq: number, e: unknown) => void): void {
    if (!this.canChange) return;
    const seq = this.nextSeq();
    this.send({ seq, kind: "reorder", lines }, reorder(id), () => accepted(seq), e => declined(seq, e));
  }

  private send(change: Change, answer: Promise<Cart>, accepted: () => void, declined: (e: unknown) => void): void {
    this.pending.push(change);
    this.changed();
    const settle = () => { this.pending = this.pending.filter(c => c !== change); };
    answer.then(
      cart => {
        settle();
        // Answers arrive in the order the server handled the changes, so the latest one is the server's cart.
        this.base = cart;
        this.amountsUnknown = false;
        for (const c of this.pending) {
          if (c.seq > change.seq) continue;
          if (c.kind === "set" && change.kind === "set" && c.item.sku === change.item.sku) c.passed = true;
          if (c.kind === "remove" && change.kind === "apply") c.passed = true;
        }
        accepted();
        this.changed();
      },
      e => {
        settle();
        declined(e);
        this.changed();
        this.refresh();
      },
    );
  }

  placeOrder(): void {
    if (!this.canOrder) return;
    this.nextSeq();
    this.placing = true;
    this.placed = null;
    this.changed();
    placeOrder().then(
      order => {
        this.placing = false;
        this.placed = order;
        this.orderError = null;
        this.base = NOTHING;
        this.amountsUnknown = true;
        this.onPlaced();
        this.changed();
        this.refresh();
      },
      e => {
        this.placing = false;
        this.orderError = messageOf(e);
        this.changed();
      },
    );
  }

  /** placeOrder doesn't answer the emptied cart, and only the server knows its amounts: ask for them */
  private refresh(): void {
    if (!this.amountsUnknown || this.refreshing || this.pending.length) return;
    this.refreshing = true;
    const asked = this.seq;
    fetchCart().then(
      cart => {
        this.refreshing = false;
        this.retryMs = RETRY_MS;
        if (!this.amountsUnknown) return;
        // Something was sent since: this answer may be from before or after it. Ask again once all is answered.
        if (asked !== this.seq) return this.refresh();
        this.base = cart;
        this.amountsUnknown = false;
        this.changed();
      },
      () => {
        this.refreshing = false;
        setTimeout(() => this.refresh(), this.retryMs);
        this.retryMs = Math.min(this.retryMs * 2, RETRY_MAX_MS);
      },
    );
  }
}
