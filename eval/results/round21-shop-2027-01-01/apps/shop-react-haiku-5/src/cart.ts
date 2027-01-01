// The cart that belongs to the whole app. The server's last answer is kept as `server`; every change still
// waiting for its answer is an op on top of it, so what the app shows is the server's cart with those ops applied.
// A declined op is dropped, which puts back what it changed. Answers arrive in the order the server handled the
// writes, and each one is the whole cart, so the last answer is the server's cart.
import * as api from "./api.js";
import type { Cart, Line } from "./api.js";
import { errorMessage, usd } from "./util";

export type Item = { sku: string; name: string; price: number };

type Op =
  | { seq: number; kind: "qty"; sku: string; name: string; price: number; qty: number }
  | { seq: number; kind: "promoApply"; code: string }
  | { seq: number; kind: "promoRemove" }
  | { seq: number; kind: "reorder"; lines: Line[] };

/** a failed change: its message, and the sequence number at the time it was declined */
type Failure = { message: string; after: number };

export type CartState = {
  seq: number;
  load: { kind: "idle" } | { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready" };
  server: Cart | null;
  ops: Op[];
  changeError: Failure | null;
  promoError: Failure | null;
  promoInput: string;
  placing: boolean;
  orderStatus: string | null;
  orderError: string | null;
};

const initial: CartState = {
  seq: 0,
  load: { kind: "idle" },
  server: null,
  ops: [],
  changeError: null,
  promoError: null,
  promoInput: "",
  placing: false,
  orderStatus: null,
  orderError: null,
};

const EMPTY: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

/** whether a cart change may start now: the cart has loaded and no order is being placed */
export function canChange(s: CartState): boolean {
  return s.load.kind === "ready" && !s.placing;
}

/** a failure stays until a change made after it is accepted */
const clearedBy = (f: Failure | null, seq: number): Failure | null => (f !== null && seq > f.after ? null : f);

export type PromoView = { kind: "none" } | { kind: "applied"; code: string } | { kind: "applying"; code: string };

export type View = {
  lines: Line[];
  count: number;
  promo: PromoView;
  /** the server's amounts, or null while a change waits for the server */
  totals: { subtotal: number; discount: number; delivery: number; total: number } | null;
};

/** the cart as the app shows it: the server's cart with the waiting ops applied; null until it has loaded */
export function viewOf(s: CartState): View | null {
  if (s.server === null) return null;
  const lines: Line[] = s.server.lines.map(l => ({ ...l }));
  let promo: PromoView = s.server.promo !== null ? { kind: "applied", code: s.server.promo } : { kind: "none" };
  for (const op of s.ops) {
    if (op.kind === "qty") {
      const i = lines.findIndex(l => l.sku === op.sku);
      if (op.qty === 0) {
        if (i >= 0) lines.splice(i, 1);
      } else if (i >= 0) {
        lines[i] = { ...lines[i], qty: op.qty };
      } else {
        lines.push({ sku: op.sku, name: op.name, price: op.price, qty: op.qty });
      }
    } else if (op.kind === "reorder") {
      for (const add of op.lines) {
        const i = lines.findIndex(l => l.sku === add.sku);
        if (i >= 0) lines[i] = { ...lines[i], qty: lines[i].qty + add.qty };
        else lines.push({ ...add });
      }
    } else if (op.kind === "promoApply") {
      promo = { kind: "applying", code: op.code };
    } else {
      promo = { kind: "none" };
    }
  }
  const t = s.server;
  return {
    lines,
    count: lines.reduce((n, l) => n + l.qty, 0),
    promo,
    totals: s.ops.length === 0 ? { subtotal: t.subtotal, discount: t.discount, delivery: t.delivery, total: t.total } : null,
  };
}

export class CartStore {
  private state: CartState = initial;
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState = (): CartState => this.state;

  private set(change: (s: CartState) => CartState): void {
    this.state = change(this.state);
    for (const listener of this.listeners) listener();
  }

  /** loads the cart when the app opens; later calls do nothing */
  load = (): void => {
    if (this.state.load.kind === "idle") this.fetchCart();
  };

  retryCart = (): void => {
    this.fetchCart();
  };

  private fetchCart(): void {
    this.set(s => ({ ...s, load: { kind: "loading" } }));
    api.fetchCart().then(
      cart => this.set(s => ({ ...s, load: { kind: "ready" }, server: cart })),
      e => this.set(s => ({ ...s, load: { kind: "error", message: errorMessage(e) } })),
    );
  }

  setPromoInput = (value: string): void => {
    this.set(s => ({ ...s, promoInput: value }));
  };

  /** one more or one less than the cart shows now */
  step = (item: Item, delta: number): void => {
    const shown = viewOf(this.state)?.lines.find(l => l.sku === item.sku)?.qty ?? 0;
    this.setQuantity(item, Math.max(0, shown + delta));
  };

  remove = (item: Item): void => {
    this.setQuantity(item, 0);
  };

  private setQuantity(item: Item, qty: number): void {
    if (!canChange(this.state)) return;
    const seq = this.begin(seq => ({ kind: "qty", seq, sku: item.sku, name: item.name, price: item.price, qty }));
    void this.settle(
      seq,
      api.setQuantity(item.sku, qty),
      (cart, s) => ({ ...s, server: cart, changeError: clearedBy(s.changeError, seq) }),
      (message, s) => ({ ...s, changeError: { message, after: s.seq } }),
    );
  }

  applyPromo = (): void => {
    const raw = this.state.promoInput;
    const code = raw.trim();
    if (!canChange(this.state) || code === "") return;
    const seq = this.begin(seq => ({ kind: "promoApply", seq, code }));
    void this.settle(
      seq,
      api.applyPromo(code),
      (cart, s) => ({
        ...s,
        server: cart,
        promoError: clearedBy(s.promoError, seq),
        promoInput: s.promoInput === raw ? "" : s.promoInput,
      }),
      (message, s) => ({ ...s, promoError: { message, after: s.seq } }),
    );
  };

  removePromo = (): void => {
    if (!canChange(this.state)) return;
    const seq = this.begin(seq => ({ kind: "promoRemove", seq }));
    void this.settle(
      seq,
      api.removePromo(),
      (cart, s) => ({ ...s, server: cart, promoError: clearedBy(s.promoError, seq) }),
      (message, s) => ({ ...s, promoError: { message, after: s.seq } }),
    );
  };

  placeOrder = (): void => {
    const s = this.state;
    if (!canChange(s) || s.ops.length > 0 || s.server === null || s.server.lines.length === 0) return;
    this.set(x => ({ ...x, placing: true, orderStatus: "placing order…" }));
    api.placeOrder().then(
      placed =>
        this.set(x => ({
          ...x,
          placing: false,
          server: EMPTY,
          orderStatus: `order #${placed.id} placed · ${usd(placed.total)}`,
          orderError: null,
        })),
      e => this.set(x => ({ ...x, placing: false, orderStatus: null, orderError: errorMessage(e) })),
    );
  };

  /** adds an order's lines to the cart; rejects with the message when the server declines */
  reorder = (orderId: number, lines: Line[]): Promise<void> => {
    if (!canChange(this.state)) return Promise.reject(new Error("the cart is not ready"));
    const seq = this.begin(seq => ({ kind: "reorder", seq, lines: lines.map(l => ({ ...l })) }));
    return this.settle(
      seq,
      api.reorder(orderId),
      (cart, s) => ({ ...s, server: cart }),
      (_message, s) => s,
    ).then(message => {
      if (message !== null) throw new Error(message);
    });
  };

  /** records a change that is now waiting for the server, and returns its sequence number */
  private begin(make: (seq: number) => Op): number {
    let seq = 0;
    this.set(s => {
      seq = s.seq + 1;
      return { ...s, seq, ops: [...s.ops, make(seq)] };
    });
    return seq;
  }

  /** drops the op once the server has answered; resolves with the decline's message, or null when accepted */
  private settle<T>(
    seq: number,
    call: Promise<T>,
    accept: (value: T, s: CartState) => CartState,
    decline: (message: string, s: CartState) => CartState,
  ): Promise<string | null> {
    const drop = (s: CartState): CartState => ({ ...s, ops: s.ops.filter(o => o.seq !== seq) });
    return call.then(
      value => {
        this.set(s => accept(value, drop(s)));
        return null;
      },
      e => {
        const message = errorMessage(e);
        this.set(s => decline(message, drop(s)));
        return message;
      },
    );
  }
}
