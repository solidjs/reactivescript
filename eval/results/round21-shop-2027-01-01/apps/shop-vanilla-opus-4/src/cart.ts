import { applyPromo, fetchCart, placeOrder, removePromo, reorder, setQuantity } from "./api.js";
import type { Cart, Line } from "./api.js";
import { messageOf } from "./dom";

type Totals = Pick<Cart, "subtotal" | "discount" | "delivery" | "total">;
/** The server's cart as of its latest answer. `totals` is null while only the lines are known (just after an order). */
type Base = { lines: readonly Line[]; promo: string | null; totals: Totals | null };

/** a change sent to the server and not answered yet */
type Change =
  | { kind: "quantity"; item: Omit<Line, "qty">; qty: number }
  | { kind: "apply"; code: string }
  | { kind: "remove-promo" }
  | { kind: "reorder"; lines: readonly Line[] };

/** the cart as shown: the server's latest answer with every unanswered change on top */
export type ShownCart = {
  lines: readonly Line[];
  promo: string | null;
  /** the code being applied, if any */
  applying: string | null;
  /** null while the server's amounts for these lines are not known */
  totals: Totals | null;
};

function applyChange(cart: ShownCart, change: Change): ShownCart {
  switch (change.kind) {
    case "quantity": return { ...cart, lines: withQuantity(cart.lines, change.item, () => change.qty) };
    case "apply": return { ...cart, applying: change.code };
    case "remove-promo": return { ...cart, promo: null, applying: null };
    case "reorder":
      return { ...cart, lines: change.lines.reduce((lines, l) => withQuantity(lines, l, qty => qty + l.qty), cart.lines) };
  }
}

function withQuantity(lines: readonly Line[], item: Omit<Line, "qty">, next: (qty: number) => number): readonly Line[] {
  const old = lines.find(l => l.sku === item.sku);
  const qty = next(old?.qty ?? 0);
  if (qty <= 0) return lines.filter(l => l !== old);
  if (old) return lines.map(l => (l === old ? { ...l, qty } : l));
  return [...lines, { sku: item.sku, name: item.name, price: item.price, qty }];
}

const baseOf = ({ lines, promo, subtotal, discount, delivery, total }: Cart): Base =>
  ({ lines, promo, totals: { subtotal, discount, delivery, total } });

/** The whole app's cart. `onChange` is called after every change of what is shown. */
export class CartStore {
  /** null while the cart loads or when it failed to load */
  shown: ShownCart | null = null;
  loadError: string | null = null;
  changeError: string | null = null;
  promoError: string | null = null;
  orderError: string | null = null;
  placing = false;
  placed: { id: number; total: number } | null = null;

  private base: Base | null = null;
  private pending: Change[] = [];

  constructor(private readonly onChange: () => void) {}

  /** whether the cart can be changed now */
  get editable(): boolean { return this.shown !== null && !this.placing; }
  get canPlaceOrder(): boolean { return this.editable && !!this.shown?.totals && this.shown.lines.length > 0; }
  quantityOf(sku: string): number { return this.shown?.lines.find(l => l.sku === sku)?.qty ?? 0; }

  async load(): Promise<void> {
    this.loadError = null;
    this.publish();
    try {
      this.base = baseOf(await fetchCart());
    } catch (e) {
      this.loadError = messageOf(e);
    }
    this.publish();
  }

  setQuantity(item: Omit<Line, "qty">, qty: number): void {
    if (!this.editable) return;
    // An error is cleared by the next attempt, so one on screen always comes from a decline after the latest attempt.
    this.changeError = null;
    void this.send({ kind: "quantity", item, qty }, () => setQuantity(item.sku, qty), m => { this.changeError = m; });
  }

  applyPromo(code: string, onAccepted: () => void): void {
    if (!this.editable) return;
    this.promoError = null;
    void this.send({ kind: "apply", code }, () => applyPromo(code), m => { this.promoError = m; }, onAccepted);
  }

  removePromo(): void {
    if (!this.editable) return;
    this.promoError = null;
    void this.send({ kind: "remove-promo" }, () => removePromo(), m => { this.promoError = m; });
  }

  reorder(id: number, lines: readonly Line[], onDeclined: (message: string) => void): void {
    if (!this.editable) return;
    void this.send({ kind: "reorder", lines }, () => reorder(id), onDeclined);
  }

  async placeOrder(): Promise<void> {
    if (!this.canPlaceOrder) return;
    this.placing = true;
    this.placed = null;
    this.orderError = null;
    this.publish();
    try {
      this.placed = await placeOrder();
      // The lines are known to be gone; what the server charges for an empty cart is its business, so ask.
      this.base = { lines: [], promo: null, totals: null };
      void this.refreshTotals(this.base);
    } catch (e) {
      this.orderError = messageOf(e);
    }
    this.placing = false;
    this.publish();
  }

  private async send(change: Change, call: () => Promise<Cart>, onDeclined: (message: string) => void, onAccepted?: () => void): Promise<void> {
    this.pending.push(change);
    this.publish();
    try {
      // Answers arrive in the order the server handled the changes, so the latest one is its current cart.
      this.base = baseOf(await call());
      onAccepted?.();
    } catch (e) {
      onDeclined(messageOf(e));
    }
    this.pending = this.pending.filter(c => c !== change);
    this.publish();
  }

  /** fills in the totals `base` lacks, unless the answer to a later change does so first */
  private async refreshTotals(base: Base): Promise<void> {
    for (let wait = 1000; this.base === base; wait = Math.min(wait * 2, 30_000)) {
      try {
        const cart = await fetchCart();
        if (this.base === base) {
          this.base = baseOf(cart);
          this.publish();
        }
        return;
      } catch {
        await new Promise(done => setTimeout(done, wait));
      }
    }
  }

  private publish(): void {
    if (this.base) {
      const { lines, promo, totals } = this.base;
      const start: ShownCart = { lines, promo, applying: null, totals: this.pending.length ? null : totals };
      this.shown = this.pending.reduce(applyChange, start);
    }
    this.onChange();
  }
}
