// The app-wide cart. It is loaded once, when the app opens; every change goes to the server at once, and the
// shown cart is the server's last answer with the changes still in the air laid over it.
import { useSyncExternalStore } from "react";
import {
  applyPromo,
  fetchCart,
  placeOrder as apiPlaceOrder,
  removePromo,
  reorder as apiReorder,
  setQuantity,
} from "./api.js";
import type { Cart, Line } from "./api.js";
import { usd } from "./money";

export type Failure = { message: string; at: number };
export type Load = { status: "loading" } | { status: "error"; message: string } | { status: "ready" };

type QtyOp = { id: number; madeAt: number; kind: "qty"; sku: string; name: string; price: number; qty: number };
type ReorderOp = { id: number; kind: "reorder"; lines: Line[] };
type PromoOp = { id: number; madeAt: number; kind: "promo"; code: string | null };
export type Op = QtyOp | ReorderOp | PromoOp;

export type State = {
  load: Load;
  server: Cart | null;          // the server's last answer
  totalsKnown: boolean;         // false after an order, until the server answers a cart again
  ops: Op[];                    // changes asked of the server and not yet answered, oldest first
  placing: boolean;
  changeError: Failure | null;
  promoError: Failure | null;
  orderError: Failure | null;
  orderStatus: string | null;
  draft: string;                // the promo code typed into the cart page
};

export type PromoView =
  | { kind: "none" }
  | { kind: "applied"; code: string }
  | { kind: "applying"; code: string }
  | { kind: "removing" };

const EMPTY_CART: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

// A clock that orders events: an error is cleared by an action made after it.
let clock = 0;
const tick = (): number => ++clock;
let nextOp = 0;

let state: State = {
  load: { status: "loading" },
  server: null,
  totalsKnown: false,
  ops: [],
  placing: false,
  changeError: null,
  promoError: null,
  orderError: null,
  orderStatus: null,
  draft: "",
};
let started = false;
const listeners = new Set<() => void>();

const setState = (patch: Partial<State>): void => {
  state = { ...state, ...patch };
  listeners.forEach(l => l());
};
const subscribe = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => { listeners.delete(l); };
};
const getState = (): State => state;

export const useStore = (): State => useSyncExternalStore(subscribe, getState);

export const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** an error is cleared by an action made after it was shown */
const clearIf = (f: Failure | null, madeAt: number): Failure | null => (f && madeAt > f.at ? null : f);
const without = (id: number): Op[] => state.ops.filter(o => o.id !== id);

/** the cart can be changed: it has loaded, and no order is being placed */
export const canChangeNow = (s: State): boolean => s.load.status === "ready" && !s.placing;
const canPlace = (s: State): boolean =>
  canChangeNow(s) && s.ops.length === 0 && s.totalsKnown && (s.server?.lines.length ?? 0) > 0;
export const canPlaceNow = canPlace;

/** the cart as shown: the server's answer with the changes still in the air applied */
export function shown(s: State): { lines: Line[]; promo: PromoView; pending: boolean } {
  const lines: Line[] = s.server ? s.server.lines.map(l => ({ ...l })) : [];
  let promo: PromoView = s.server?.promo ? { kind: "applied", code: s.server.promo } : { kind: "none" };
  for (const op of s.ops) {
    if (op.kind === "qty") {
      const i = lines.findIndex(l => l.sku === op.sku);
      if (op.qty <= 0) {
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
    } else {
      promo = op.code === null ? { kind: "removing" } : { kind: "applying", code: op.code };
    }
  }
  return { lines, promo, pending: s.ops.length > 0 };
}

function loadCart(): void {
  fetchCart().then(
    cart => setState({ load: { status: "ready" }, server: cart, totalsKnown: true }),
    e => setState({ load: { status: "error", message: errorText(e) } }),
  );
}

/** loads the cart, once, when the app opens */
export function startCart(): void {
  if (started) return;
  started = true;
  loadCart();
}

export function retryCart(): void {
  setState({ load: { status: "loading" } });
  loadCart();
}

export function setDraft(draft: string): void {
  setState({ draft });
}

export function setQty(sku: string, name: string, price: number, qty: number): void {
  if (!canChangeNow(state)) return;
  const op: QtyOp = { id: ++nextOp, madeAt: tick(), kind: "qty", sku, name, price, qty };
  setState({ ops: [...state.ops, op] });
  setQuantity(sku, qty).then(
    cart => setState({
      server: cart,
      totalsKnown: true,
      ops: without(op.id),
      changeError: clearIf(state.changeError, op.madeAt),
    }),
    e => setState({ ops: without(op.id), changeError: { message: errorText(e), at: tick() } }),
  );
}

function promoChange(op: PromoOp, call: Promise<Cart>): void {
  setState({ ops: [...state.ops, op] });
  call.then(
    cart => setState({
      server: cart,
      totalsKnown: true,
      ops: without(op.id),
      promoError: clearIf(state.promoError, op.madeAt),
      draft: op.code !== null && state.draft.trim() === op.code ? "" : state.draft,
    }),
    e => setState({ ops: without(op.id), promoError: { message: errorText(e), at: tick() } }),
  );
}

export function applyCode(code: string): void {
  if (!canChangeNow(state)) return;
  promoChange({ id: ++nextOp, madeAt: tick(), kind: "promo", code }, applyPromo(code));
}

export function removeCode(): void {
  if (!canChangeNow(state)) return;
  promoChange({ id: ++nextOp, madeAt: tick(), kind: "promo", code: null }, removePromo());
}

/** adds an order's lines to the cart at once, then asks the server; a decline is thrown to the caller */
export function reorderLines(orderId: number, lines: Line[]): Promise<void> {
  if (!canChangeNow(state)) return Promise.reject(new Error("the cart is not ready"));
  const op: ReorderOp = { id: ++nextOp, kind: "reorder", lines };
  setState({ ops: [...state.ops, op] });
  return apiReorder(orderId).then(
    cart => { setState({ server: cart, totalsKnown: true, ops: without(op.id) }); },
    e => { setState({ ops: without(op.id) }); throw e; },
  );
}

export function placeCart(): void {
  if (!canPlace(state)) return;
  const madeAt = tick();
  setState({ placing: true, orderStatus: null });
  apiPlaceOrder().then(
    r => setState({
      placing: false,
      server: EMPTY_CART,
      totalsKnown: false,
      orderStatus: `order #${r.id} placed · ${usd(r.total)}`,
      orderError: clearIf(state.orderError, madeAt),
    }),
    e => setState({ placing: false, orderError: { message: errorText(e), at: tick() } }),
  );
}

export { tick };
