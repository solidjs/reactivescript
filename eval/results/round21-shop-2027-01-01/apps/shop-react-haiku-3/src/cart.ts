// The cart belongs to the whole app: one store, loaded once, shared by every page.
//
// The server holds the cart. `cart` below is its last answer. Every change the app asks for is kept in `ops` until
// the server answers it: while it is in the air the app shows the cart as it would be with the changes applied, and
// the totals read `updating`. A declined change is dropped, which puts back what it changed.
import { useSyncExternalStore } from "react";
import { applyPromo, fetchCart, placeOrder, removePromo, reorder, setQuantity } from "./api.js";
import type { Cart, Line } from "./api.js";
import { errorMessage, usd } from "./format";

export type Item = { sku: string; name: string; price: number };

type Op =
  | { kind: "set"; seq: number; item: Item; qty: number }
  | { kind: "add"; seq: number; lines: Line[] }
  | { kind: "apply"; seq: number; code: string }
  | { kind: "unapply"; seq: number };

/** a declined change's error; `seq` is the change's place in the order the app sent them */
type Failure = { seq: number; message: string };

type State = {
  started: boolean;
  cart: Cart | null;
  loadError: string | null;
  ops: Op[];
  changeError: Failure | null;
  promoError: Failure | null;
  orderError: Failure | null;
  orderStatus: string | null;
  placing: boolean;
  promoInput: string;
  seq: number;
};

const EMPTY_CART: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

let state: State = {
  started: false,
  cart: null,
  loadError: null,
  ops: [],
  changeError: null,
  promoError: null,
  orderError: null,
  orderStatus: null,
  placing: false,
  promoInput: "",
  seq: 0,
};

const listeners = new Set<() => void>();

function update(change: (s: State) => State): void {
  state = change(state);
  for (const listen of listeners) listen();
}

function subscribe(listen: () => void): () => void {
  listeners.add(listen);
  return () => {
    listeners.delete(listen);
  };
}

const drop = (ops: Op[], seq: number): Op[] => ops.filter(op => op.seq !== seq);
/** an error goes away once a change sent after it is accepted */
const clearOlder = (f: Failure | null, seq: number): Failure | null => (f && seq > f.seq ? null : f);
const locked = (): boolean => !state.cart || state.placing;

/** the cart as the user sees it: the server's cart with the changes still in the air applied */
export type View = {
  base: Cart;
  lines: Line[];
  pending: boolean;
  promo: string | null;
  promoText: string;
};

export const qtyOf = (lines: Line[], sku: string): number => lines.find(l => l.sku === sku)?.qty ?? 0;

function withLine(lines: Line[], item: Item, qty: number): Line[] {
  const i = lines.findIndex(l => l.sku === item.sku);
  if (qty <= 0) return i < 0 ? lines : lines.filter((_, j) => j !== i);
  if (i < 0) return [...lines, { sku: item.sku, name: item.name, price: item.price, qty }];
  return lines.map((l, j) => (j === i ? { ...l, qty } : l));
}

function viewOf(s: State): View | null {
  if (!s.cart) return null;
  let lines = s.cart.lines;
  let lastPromo: Op | undefined;
  for (const op of s.ops) {
    if (op.kind === "set") lines = withLine(lines, op.item, op.qty);
    else if (op.kind === "add") for (const l of op.lines) lines = withLine(lines, l, qtyOf(lines, l.sku) + l.qty);
    else lastPromo = op;
  }
  const promo = lastPromo ? null : s.cart.promo;
  const promoText =
    lastPromo?.kind === "apply" ? `applying ${lastPromo.code}…` : promo !== null ? `promo ${promo}` : "no promo";
  return { base: s.cart, lines, pending: s.ops.length > 0, promo, promoText };
}

export function countOf(view: View): number {
  return view.lines.reduce((n, l) => n + l.qty, 0);
}

export function useCart() {
  const s = useSyncExternalStore(subscribe, () => state);
  return { ...s, view: viewOf(s), locked: !s.cart || s.placing };
}

export function ensureCart(): void {
  if (!state.started) loadCart();
}

export function loadCart(): void {
  update(s => ({ ...s, started: true, loadError: null }));
  fetchCart().then(
    cart => update(s => ({ ...s, cart, loadError: null })),
    e => update(s => ({ ...s, loadError: errorMessage(e) })),
  );
}

/** sets the quantity of `item` in the cart; 0 takes it out */
export function setQty(item: Item, qty: number): void {
  if (locked()) return;
  const seq = state.seq + 1;
  update(s => ({ ...s, seq, ops: [...s.ops, { kind: "set", seq, item, qty }] }));
  setQuantity(item.sku, qty).then(
    cart => update(s => ({ ...s, cart, ops: drop(s.ops, seq), changeError: clearOlder(s.changeError, seq) })),
    e => update(s => ({ ...s, ops: drop(s.ops, seq), changeError: { seq, message: errorMessage(e) } })),
  );
}

export function typePromo(text: string): void {
  update(s => ({ ...s, promoInput: text }));
}

export function applyCode(): void {
  const code = state.promoInput.trim();
  if (!code || locked()) return;
  const seq = state.seq + 1;
  update(s => ({ ...s, seq, ops: [...s.ops, { kind: "apply", seq, code }] }));
  applyPromo(code).then(
    cart =>
      update(s => ({
        ...s,
        cart,
        ops: drop(s.ops, seq),
        promoError: clearOlder(s.promoError, seq),
        promoInput: s.promoInput.trim() === code ? "" : s.promoInput,
      })),
    e => update(s => ({ ...s, ops: drop(s.ops, seq), promoError: { seq, message: errorMessage(e) } })),
  );
}

export function removeCode(): void {
  if (locked()) return;
  const seq = state.seq + 1;
  update(s => ({ ...s, seq, ops: [...s.ops, { kind: "unapply", seq }] }));
  removePromo().then(
    cart => update(s => ({ ...s, cart, ops: drop(s.ops, seq), promoError: clearOlder(s.promoError, seq) })),
    e => update(s => ({ ...s, ops: drop(s.ops, seq), promoError: { seq, message: errorMessage(e) } })),
  );
}

export function placeCart(): void {
  const view = viewOf(state);
  if (!view || view.lines.length === 0 || view.pending || state.placing) return;
  const seq = state.seq + 1;
  update(s => ({ ...s, seq, placing: true, orderStatus: "placing order…" }));
  placeOrder().then(
    ({ id, total }) =>
      update(s => ({
        ...s,
        cart: EMPTY_CART,
        placing: false,
        orderStatus: `order #${id} placed · ${usd(total)}`,
        orderError: clearOlder(s.orderError, seq),
      })),
    e =>
      update(s => ({
        ...s,
        placing: false,
        orderStatus: null,
        orderError: { seq, message: errorMessage(e) },
      })),
  );
}

/** adds an order's lines to the cart; resolves with the decline's message, or null when accepted */
export function reorderCart(id: number, lines: Line[]): Promise<string | null> {
  if (locked()) return Promise.resolve(null);
  const seq = state.seq + 1;
  update(s => ({ ...s, seq, ops: [...s.ops, { kind: "add", seq, lines }] }));
  return reorder(id).then(
    cart => {
      update(s => ({ ...s, cart, ops: drop(s.ops, seq) }));
      return null;
    },
    e => {
      update(s => ({ ...s, ops: drop(s.ops, seq) }));
      return errorMessage(e);
    },
  );
}
