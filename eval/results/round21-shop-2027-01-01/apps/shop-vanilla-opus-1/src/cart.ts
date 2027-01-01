import * as api from "./api.js";
import type { Cart, Line } from "./api.js";
import { ErrorLog, messageOf, tick, usd } from "./util";

/** A change the server has not answered yet. */
type Change =
  | { kind: "quantity"; item: { sku: string; name: string; price: number }; qty: number }
  | { kind: "reorder"; lines: Line[] }
  | { kind: "apply"; code: string }
  | { kind: "remove" };

type Answer = { accepted?: () => void; declined: (message: string) => void };

export type PromoView = { state: "none" } | { state: "applying" | "applied"; code: string };

/** The cart as shown. */
export type CartView = {
  lines: Line[];
  count: number;
  promo: PromoView;
  /** The server's amounts, or null while it has yet to work them out for these lines. */
  amounts: { subtotal: number; discount: number; delivery: number; total: number } | null;
  hasDiscount: boolean;
};

const EMPTY: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };
const REFRESH_RETRY_MS = 2000;
const REFRESH_RETRY_MAX_MS = 30000;

function withQuantity(lines: Line[], item: { sku: string; name: string; price: number }, qty: number): Line[] {
  if (qty <= 0) return lines.filter(l => l.sku !== item.sku);
  if (lines.some(l => l.sku === item.sku)) return lines.map(l => (l.sku === item.sku ? { ...l, qty } : l));
  return [...lines, { sku: item.sku, name: item.name, price: item.price, qty }];
}

/**
 * The app's one cart: the server's last answer with the unanswered changes replayed on top. Answers arrive in the
 * order the server handled the changes, so the latest answer is always the newest cart and holds none of the changes
 * still in the air. A declined change just leaves the list.
 */
export class CartStore {
  status: "loading" | "failed" | "ready" = "loading";
  loadError = "";
  view: CartView | null = null;
  placing = false;
  placed: { id: number; total: number } | null = null;
  readonly changeErrors = new ErrorLog();
  readonly promoErrors = new ErrorLog();
  readonly orderErrors = new ErrorLog();

  private server: Cart = EMPTY;
  private changes: Change[] = [];
  /** An order emptied the cart, and the server has not given the empty cart's amounts yet. */
  private amountsStale = false;
  private refreshing = false;
  private refreshDelay = REFRESH_RETRY_MS;

  constructor(private readonly changed: () => void) {}

  load(): void {
    this.status = "loading";
    this.update();
    api.fetchCart().then(
      cart => {
        this.status = "ready";
        this.server = cart;
        this.update();
      },
      e => {
        this.status = "failed";
        this.loadError = messageOf(e);
        this.update();
      },
    );
  }

  get canChange(): boolean {
    return this.status === "ready" && !this.placing;
  }

  get canPlaceOrder(): boolean {
    return this.canChange && !!this.view?.amounts && this.view.lines.length > 0;
  }

  quantityOf(sku: string): number {
    return this.view?.lines.find(l => l.sku === sku)?.qty ?? 0;
  }

  setQuantity(item: { sku: string; name: string; price: number }, qty: number): void {
    if (!this.canChange) return;
    const madeAt = tick();
    this.send({ kind: "quantity", item, qty }, () => api.setQuantity(item.sku, qty), {
      accepted: () => this.changeErrors.answered(madeAt, null),
      declined: message => this.changeErrors.answered(madeAt, `change error: ${message}`),
    });
  }

  applyPromo(code: string, accepted: () => void): void {
    if (!this.canChange) return;
    const madeAt = tick();
    this.send({ kind: "apply", code }, () => api.applyPromo(code), {
      accepted: () => {
        this.promoErrors.answered(madeAt, null);
        accepted();
      },
      declined: message => this.promoErrors.answered(madeAt, `promo error: ${message}`),
    });
  }

  removePromo(): void {
    if (!this.canChange) return;
    const madeAt = tick();
    this.send({ kind: "remove" }, () => api.removePromo(), {
      accepted: () => this.promoErrors.answered(madeAt, null),
      declined: message => this.promoErrors.answered(madeAt, `promo error: ${message}`),
    });
  }

  reorder(id: number, lines: Line[], answer: Answer): void {
    if (!this.canChange) return;
    this.send({ kind: "reorder", lines }, () => api.reorder(id), answer);
  }

  placeOrder(): void {
    if (!this.canPlaceOrder) return;
    const madeAt = tick();
    this.placing = true;
    this.placed = null;
    this.update();
    api.placeOrder().then(
      order => {
        this.placing = false;
        this.placed = order;
        this.orderErrors.answered(madeAt, null);
        this.server = EMPTY;
        this.amountsStale = true;
        this.refreshDelay = REFRESH_RETRY_MS;
        this.update();
      },
      e => {
        this.placing = false;
        this.orderErrors.answered(madeAt, `order error: ${messageOf(e)}`);
        this.update();
      },
    );
  }

  get orderStatus(): string | null {
    if (this.placing) return "placing order…";
    return this.placed && `order #${this.placed.id} placed · ${usd(this.placed.total)}`;
  }

  private send(change: Change, call: () => Promise<Cart>, answer: Answer): void {
    this.changes.push(change);
    this.update();
    const settle = () => {
      this.changes = this.changes.filter(c => c !== change);
    };
    call().then(
      cart => {
        settle();
        this.server = cart;
        this.amountsStale = false;
        answer.accepted?.();
        this.update();
      },
      e => {
        settle();
        answer.declined(messageOf(e));
        this.update();
      },
    );
  }

  private update(): void {
    this.view = this.status === "ready" ? this.replay() : null;
    this.changed();
    this.refreshAmounts();
  }

  private replay(): CartView {
    let { lines } = this.server;
    let applied = this.server.promo;
    let promo: PromoView = applied === null ? { state: "none" } : { state: "applied", code: applied };
    for (const change of this.changes) {
      if (change.kind === "quantity") {
        lines = withQuantity(lines, change.item, change.qty);
      } else if (change.kind === "reorder") {
        for (const line of change.lines) {
          const held = lines.find(l => l.sku === line.sku)?.qty ?? 0;
          lines = withQuantity(lines, line, held + line.qty);
        }
      } else if (change.kind === "apply") {
        promo = { state: "applying", code: change.code };
      } else {
        applied = null;
        promo = { state: "none" };
      }
    }
    const { subtotal, discount, delivery, total } = this.server;
    return {
      lines,
      count: lines.reduce((n, l) => n + l.qty, 0),
      promo,
      amounts: this.changes.length || this.amountsStale ? null : { subtotal, discount, delivery, total },
      hasDiscount: applied !== null,
    };
  }

  /**
   * After an order, asks for the emptied cart: only the server knows its amounts. An answer that comes while a change
   * is in the air is not used, as it may or may not hold that change; the change's own answer brings the amounts, or,
   * if it is declined, this asks again.
   */
  private refreshAmounts(): void {
    if (!this.amountsStale || this.refreshing || this.changes.length) return;
    this.refreshing = true;
    api.fetchCart().then(
      cart => {
        this.refreshing = false;
        if (this.amountsStale && !this.changes.length) {
          this.server = cart;
          this.amountsStale = false;
        }
        this.update();
      },
      () => {
        setTimeout(() => {
          this.refreshing = false;
          this.refreshAmounts();
        }, this.refreshDelay);
        this.refreshDelay = Math.min(this.refreshDelay * 2, REFRESH_RETRY_MAX_MS);
      },
    );
  }
}
