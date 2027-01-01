import * as api from "./api.js";
import type { Cart, Line } from "./api.js";

export type LoadState =
  | { status: "loading" }
  | { status: "ready" }
  | { status: "error"; message: string };

export type PromoView =
  | { kind: "none" }
  | { kind: "applied"; code: string }
  | { kind: "applying"; code: string };

/** a cart change the server has not answered yet */
type Op =
  | { kind: "qty"; sku: string; name: string; price: number; qty: number }
  | { kind: "apply"; code: string }
  | { kind: "remove" }
  | { kind: "reorder"; lines: Line[] };

/** an error, with the tick at which it was shown: a later accepted change clears it */
type Stamped = { at: number; message: string };

export const usd = (cents: number): string => `$${(cents / 100).toFixed(2)}`;
export const msgOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function setLine(lines: Line[], sku: string, name: string, price: number, qty: number): void {
  const i = lines.findIndex(l => l.sku === sku);
  if (qty <= 0) {
    if (i >= 0) lines.splice(i, 1);
    return;
  }
  if (i >= 0) lines[i].qty = qty;
  else lines.push({ sku, name, price, qty });
}

function addLine(lines: Line[], add: Line): void {
  const i = lines.findIndex(l => l.sku === add.sku);
  if (i >= 0) lines[i].qty += add.qty;
  else lines.push({ ...add });
}

/**
 * The one cart of the whole app. `confirmed` is the server's last answer; the cart on screen is that answer with
 * the changes still in the air laid over it, in the order they were sent. Totals are only shown from the answer,
 * so while anything is in the air they read `updating`.
 */
export function createStore() {
  const listeners = new Set<() => void>();
  let tick = 0;
  let load: LoadState = { status: "loading" };
  let confirmed: Cart | null = null;
  let pending: Op[] = [];
  let placing = false;
  let placedOrder: { id: number; total: number } | null = null;
  let changeErr: Stamped | null = null;
  let promoErr: Stamped | null = null;
  let orderErr: Stamped | null = null;

  const emit = (): void => {
    for (const fn of [...listeners]) fn();
  };
  const stamp = (): number => ++tick;
  const drop = (op: Op): void => {
    pending = pending.filter(o => o !== op);
  };
  const isReady = (): boolean => load.status === "ready";
  const locked = (): boolean => !isReady() || placing;

  function shownLines(): Line[] {
    const lines: Line[] = (confirmed?.lines ?? []).map(l => ({ ...l }));
    for (const op of pending) {
      if (op.kind === "qty") setLine(lines, op.sku, op.name, op.price, op.qty);
      else if (op.kind === "reorder") for (const l of op.lines) addLine(lines, l);
    }
    return lines;
  }

  function promoView(): PromoView {
    for (let i = pending.length - 1; i >= 0; i--) {
      const op = pending[i];
      if (op.kind === "apply") return { kind: "applying", code: op.code };
      if (op.kind === "remove") return { kind: "none" };
    }
    return confirmed?.promo ? { kind: "applied", code: confirmed.promo } : { kind: "none" };
  }

  function loadCart(): void {
    load = { status: "loading" };
    emit();
    api.fetchCart().then(
      cart => {
        confirmed = cart;
        load = { status: "ready" };
        emit();
      },
      e => {
        load = { status: "error", message: msgOf(e) };
        emit();
      },
    );
  }

  function changeQty(sku: string, name: string, price: number, qty: number): void {
    if (locked()) return;
    const at = stamp();
    const op: Op = { kind: "qty", sku, name, price, qty };
    pending.push(op);
    emit();
    api.setQuantity(sku, qty).then(
      cart => {
        drop(op);
        confirmed = cart;
        if (changeErr && at > changeErr.at) changeErr = null;
        emit();
      },
      e => {
        drop(op);
        changeErr = { at: stamp(), message: msgOf(e) };
        emit();
      },
    );
  }

  function applyPromo(code: string, accepted: () => void): void {
    if (locked()) return;
    const at = stamp();
    const op: Op = { kind: "apply", code };
    pending.push(op);
    emit();
    api.applyPromo(code).then(
      cart => {
        drop(op);
        confirmed = cart;
        if (promoErr && at > promoErr.at) promoErr = null;
        accepted();
        emit();
      },
      e => {
        drop(op);
        promoErr = { at: stamp(), message: msgOf(e) };
        emit();
      },
    );
  }

  function removePromo(): void {
    if (locked()) return;
    const at = stamp();
    const op: Op = { kind: "remove" };
    pending.push(op);
    emit();
    api.removePromo().then(
      cart => {
        drop(op);
        confirmed = cart;
        if (promoErr && at > promoErr.at) promoErr = null;
        emit();
      },
      e => {
        drop(op);
        promoErr = { at: stamp(), message: msgOf(e) };
        emit();
      },
    );
  }

  const canPlace = (): boolean => isReady() && !placing && pending.length === 0 && shownLines().length > 0;

  function placeOrder(): void {
    if (!canPlace()) return;
    const at = stamp();
    placing = true;
    placedOrder = null;
    emit();
    api.placeOrder().then(
      order => {
        placing = false;
        confirmed = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };
        if (orderErr && at > orderErr.at) orderErr = null;
        placedOrder = order;
        emit();
      },
      e => {
        placing = false;
        orderErr = { at: stamp(), message: msgOf(e) };
        emit();
      },
    );
  }

  /** adds an order's lines to the cart at once; resolves when the server accepts, rejects when it declines */
  function reorder(orderId: number, lines: Line[]): Promise<void> {
    if (locked()) return Promise.reject(new Error("the cart is not ready"));
    const op: Op = { kind: "reorder", lines: lines.map(l => ({ ...l })) };
    pending.push(op);
    emit();
    return api.reorder(orderId).then(
      cart => {
        drop(op);
        confirmed = cart;
        emit();
      },
      e => {
        drop(op);
        emit();
        throw e;
      },
    );
  }

  return {
    subscribe(fn: () => void): () => void {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    stamp,
    loadCart,
    load: (): LoadState => load,
    ready: isReady,
    locked,
    canPlace,
    lines: shownLines,
    qty: (sku: string): number => shownLines().find(l => l.sku === sku)?.qty ?? 0,
    pendingCount: (): number => pending.length,
    totals: (): Cart | null => confirmed,
    promoView,
    changeQty,
    applyPromo,
    removePromo,
    placeOrder,
    reorder,
    placing: (): boolean => placing,
    placedOrder: (): { id: number; total: number } | null => placedOrder,
    changeError: (): string | null => (changeErr ? changeErr.message : null),
    promoError: (): string | null => (promoErr ? promoErr.message : null),
    orderError: (): string | null => (orderErr ? orderErr.message : null),
  };
}

export type Store = ReturnType<typeof createStore>;
