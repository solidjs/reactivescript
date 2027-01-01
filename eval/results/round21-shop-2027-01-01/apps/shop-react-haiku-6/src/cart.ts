import type { Cart, Line } from "./api";

/** an amount in cents, as the brief writes it: `$4.50` */
export const usd = (cents: number): string => `$${(cents / 100).toFixed(2)}`;

let lastSeq = 0;
/** the next number for a write or an order action; a later action has a bigger one */
export const nextSeq = (): number => ++lastSeq;

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** what a view has loaded, is still loading, or failed to load */
export type Load<T> = { status: "loading" } | { status: "error"; message: string } | { status: "ok"; value: T };

/** a cart change the server has not answered yet; `seq` names it, and is also its id */
export type Pending =
  | { kind: "qty"; seq: number; sku: string; name: string; price: number; qty: number }
  | { kind: "promo"; seq: number; code: string | null; typed: string | null }
  | { kind: "reorder"; seq: number; lines: Line[] };

/** a declined action's error, with the `seq` of the action that was declined */
export type Failure = { seq: number; message: string };

export type CartState = {
  attempt: number;
  /** the cart as the server last answered it; null while loading or after a failed load */
  base: Cart | null;
  loadError: string | null;
  pending: Pending[];
  placing: boolean;
  orderStatus: string | null;
  orderError: Failure | null;
  changeError: Failure | null;
  promoError: Failure | null;
  promoInput: string;
};

export const initialCartState: CartState = {
  attempt: 0,
  base: null,
  loadError: null,
  pending: [],
  placing: false,
  orderStatus: null,
  orderError: null,
  changeError: null,
  promoError: null,
  promoInput: "",
};

export type CartAction =
  | { type: "retry" }
  | { type: "loaded"; attempt: number; cart: Cart }
  | { type: "loadFailed"; attempt: number; message: string }
  | { type: "send"; op: Pending }
  | { type: "settled"; seq: number; cart: Cart }
  | { type: "declined"; seq: number; message: string }
  | { type: "promoInput"; value: string }
  | { type: "placing" }
  | { type: "orderPlaced"; seq: number; id: number; total: number }
  | { type: "orderDeclined"; seq: number; message: string };

export function cartReducer(s: CartState, a: CartAction): CartState {
  switch (a.type) {
    case "retry":
      return { ...s, attempt: s.attempt + 1, base: null, loadError: null };
    case "loaded":
      return a.attempt === s.attempt ? { ...s, base: a.cart, loadError: null } : s;
    case "loadFailed":
      return a.attempt === s.attempt ? { ...s, loadError: a.message } : s;
    case "send":
      return { ...s, pending: [...s.pending, a.op] };
    case "settled": {
      // The server answers in the order it handled the writes, and each answer is the whole cart.
      const op = s.pending.find(p => p.seq === a.seq);
      const next: CartState = { ...s, base: a.cart, pending: s.pending.filter(p => p.seq !== a.seq) };
      if (op?.kind === "qty" && s.changeError && op.seq > s.changeError.seq) next.changeError = null;
      if (op?.kind === "promo") {
        if (s.promoError && op.seq > s.promoError.seq) next.promoError = null;
        if (op.typed !== null && s.promoInput === op.typed) next.promoInput = "";
      }
      return next;
    }
    case "declined": {
      const op = s.pending.find(p => p.seq === a.seq);
      const next: CartState = { ...s, pending: s.pending.filter(p => p.seq !== a.seq) };
      if (op?.kind === "qty") next.changeError = { seq: a.seq, message: a.message };
      if (op?.kind === "promo") next.promoError = { seq: a.seq, message: a.message };
      return next;
    }
    case "promoInput":
      return { ...s, promoInput: a.value };
    case "placing":
      return { ...s, placing: true, orderStatus: null };
    case "orderPlaced":
      return {
        ...s,
        placing: false,
        base: { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 },
        pending: [],
        orderStatus: `order #${a.id} placed · ${usd(a.total)}`,
        orderError: s.orderError && a.seq > s.orderError.seq ? null : s.orderError,
      };
    case "orderDeclined":
      return { ...s, placing: false, orderStatus: null, orderError: { seq: a.seq, message: a.message } };
  }
}

export type PromoView = { kind: "none" } | { kind: "applied"; code: string } | { kind: "applying"; code: string };

/** the cart as it is on screen: the server's last answer with the changes still waiting laid over it */
export type Shown = {
  lines: Line[];
  count: number;
  promo: PromoView;
  /** true when nothing is waiting for the server, so the server's amounts are the ones to show */
  settled: boolean;
  totals: Cart;
};

export function shown(s: CartState): Shown | null {
  const base = s.base;
  if (base === null) return null;
  const lines: Line[] = base.lines.map(l => ({ ...l }));
  let promo: PromoView = base.promo === null ? { kind: "none" } : { kind: "applied", code: base.promo };
  for (const op of s.pending) {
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
      for (const l of op.lines) {
        const i = lines.findIndex(x => x.sku === l.sku);
        if (i >= 0) lines[i] = { ...lines[i], qty: lines[i].qty + l.qty };
        else lines.push({ ...l });
      }
    } else {
      promo = op.code === null ? { kind: "none" } : { kind: "applying", code: op.code };
    }
  }
  return {
    lines,
    count: lines.reduce((n, l) => n + l.qty, 0),
    promo,
    settled: s.pending.length === 0,
    totals: base,
  };
}

/** cart changes are allowed once the cart has loaded and no order is being placed */
export const canWrite = (s: CartState): boolean => s.base !== null && !s.placing;

/** an order needs lines, and every amount on screen must be the server's */
export const canPlace = (s: CartState): boolean =>
  canWrite(s) && s.pending.length === 0 && s.base !== null && s.base.lines.length > 0;
