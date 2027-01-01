import * as api from "./api.js";
import type { Cart, Line } from "./api.js";
import { messageOf } from "./dom";
import { Errors, now } from "./errors";

type Item = { sku: string; name: string; price: number };
type Change =
  | { kind: "quantity"; item: Item; qty: number }
  | { kind: "reorder"; lines: Line[] }
  | { kind: "apply"; code: string }
  | { kind: "remove" };

export type CartView = {
  lines: Line[];
  promo: { state: "none" } | { state: "applying" | "applied"; code: string };
  /** the server's amounts for exactly these lines and promo, or null while they aren't known */
  amounts: Cart | null;
  /** the server's cart has a promo that the cart as shown still has, or is replacing */
  discounted: boolean;
};

const EMPTY: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };
const RESYNC_DELAY = 3000;

/**
 * The app's one cart: the server's last answer with the changes still in the air replayed over it. Answers arrive in
 * the order the server handled the changes, so the last to arrive is always the newest cart, and a declined change
 * goes back just by no longer being replayed.
 */
export class CartStore {
  readonly changeErrors = new Errors();
  readonly promoErrors = new Errors();
  readonly orderErrors = new Errors();
  loadError: string | null = null;
  placing = false;
  placed: { id: number; total: number } | null = null;

  private server: Cart | null = null;
  private inAir: Change[] = [];
  private answers = 0;
  /** the server emptied the cart with an order and hasn't yet said what it holds now */
  private amountsUnknown = false;

  constructor(private readonly changed: () => void, private readonly onPlaced: () => void) {}

  load(): void {
    this.loadError = null;
    api.fetchCart().then(
      cart => this.take(cart),
      e => { this.loadError = messageOf(e); },
    ).then(this.changed);
    this.changed();
  }

  /** whether the cart can be changed now */
  get open(): boolean { return this.server !== null && !this.placing; }

  /** the cart as shown, or null while it has not loaded */
  view(): CartView | null {
    const { server } = this;
    if (!server) return null;
    const lines = server.lines.map(l => ({ ...l }));
    let promo: CartView["promo"] = server.promo === null ? { state: "none" } : { state: "applied", code: server.promo };
    const set = (item: Item, qtyFrom: (was: number) => number) => {
      const i = lines.findIndex(l => l.sku === item.sku);
      const line = lines[i];
      const qty = qtyFrom(line?.qty ?? 0);
      if (qty <= 0) { if (line) lines.splice(i, 1); }
      else if (line) line.qty = qty;
      else lines.push({ sku: item.sku, name: item.name, price: item.price, qty });
    };
    for (const c of this.inAir) {
      if (c.kind === "quantity") set(c.item, () => c.qty);
      else if (c.kind === "reorder") for (const l of c.lines) set(l, was => was + l.qty);
      else if (c.kind === "apply") promo = { state: "applying", code: c.code };
      else promo = { state: "none" };
    }
    return {
      lines,
      promo,
      amounts: this.inAir.length || this.amountsUnknown ? null : server,
      discounted: server.promo !== null && promo.state !== "none",
    };
  }

  quantity(sku: string): number { return this.view()?.lines.find(l => l.sku === sku)?.qty ?? 0; }

  /** ask for `by` more than shown */
  changeQuantity(item: Item, by: number): void { this.setQuantity(item, this.quantity(item.sku) + by); }

  setQuantity(item: Item, qty: number): void {
    if (!this.open) return;
    const madeAt = now();
    this.send({ kind: "quantity", item, qty }, api.setQuantity(item.sku, qty),
      () => this.changeErrors.accepted(madeAt),
      message => this.changeErrors.declined(madeAt, `change error: ${message}`));
  }

  applyPromo(code: string, accepted: () => void): void {
    if (!this.open) return;
    const madeAt = now();
    this.send({ kind: "apply", code }, api.applyPromo(code),
      () => { this.promoErrors.accepted(madeAt); accepted(); },
      message => this.promoErrors.declined(madeAt, `promo error: ${message}`));
  }

  removePromo(): void {
    if (!this.open) return;
    const madeAt = now();
    this.send({ kind: "remove" }, api.removePromo(),
      () => this.promoErrors.accepted(madeAt),
      message => this.promoErrors.declined(madeAt, `promo error: ${message}`));
  }

  reorder(id: number, lines: Line[], accepted: () => void, declined: (message: string) => void): void {
    if (!this.open) return;
    this.send({ kind: "reorder", lines }, api.reorder(id), accepted, declined);
  }

  get canPlace(): boolean {
    const view = this.view();
    return this.open && !!view?.amounts && view.lines.length > 0;
  }

  placeOrder(): void {
    if (!this.canPlace) return;
    const madeAt = now();
    this.placing = true;
    this.placed = null;
    api.placeOrder().then(
      order => {
        this.placing = false;
        this.placed = order;
        this.orderErrors.accepted(madeAt);
        this.take(EMPTY);
        this.amountsUnknown = true;
        this.resync();
        this.onPlaced();
      },
      e => {
        this.placing = false;
        this.orderErrors.declined(madeAt, `order error: ${messageOf(e)}`);
      },
    ).then(this.changed);
    this.changed();
  }

  private send(change: Change, answer: Promise<Cart>, accepted: () => void, declined: (message: string) => void): void {
    this.inAir.push(change);
    const answered = () => { this.inAir = this.inAir.filter(c => c !== change); };
    answer.then(
      cart => { answered(); this.take(cart); accepted(); },
      e => { answered(); declined(messageOf(e)); },
    ).then(this.changed);
    this.changed();
  }

  private take(cart: Cart): void {
    this.server = cart;
    this.amountsUnknown = false;
    this.answers++;
  }

  /** ask for the cart's amounts after an order; any answer to a change that comes first is newer and settles it */
  private resync(): void {
    const since = this.answers;
    api.fetchCart().then(
      cart => { if (since === this.answers) { this.take(cart); this.changed(); } },
      () => { setTimeout(() => { if (since === this.answers) this.resync(); }, RESYNC_DELAY); },
    );
  }
}
