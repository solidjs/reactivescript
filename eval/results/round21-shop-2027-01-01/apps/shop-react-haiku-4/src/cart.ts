import { createContext, useContext, useSyncExternalStore } from "react";
import { applyPromo, fetchCart, placeOrder, removePromo, reorder, setQuantity } from "./api.js";
import type { Cart, Line } from "./api.js";

/** an async value a page shows: loading, the value, or the error's message */
export type Async<T> = { status: "loading" } | { status: "ok"; value: T } | { status: "error"; message: string };

/** an amount in cents, as the brief writes it: `$4.50` */
export const usd = (cents: number): string => `$${(cents / 100).toFixed(2)}`;

export function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

type Load = { status: "idle" } | { status: "loading" } | { status: "ok" } | { status: "error"; message: string };

/** a change the app has asked for and the server has not answered yet */
type Op =
  | { seq: number; kind: "set"; sku: string; name: string; price: number; qty: number }
  | { seq: number; kind: "add"; lines: Line[] }
  | { seq: number; kind: "promo"; code: string | null };
type Unseq<T> = T extends unknown ? Omit<T, "seq"> : never;
type Body = Unseq<Op>;

/** an error, with the number of the last change sent when it was shown */
type Since = { message: string; since: number };

export type CartState = {
  load: Load;
  /** the server's latest answer for the whole cart; null until the cart has loaded */
  server: Cart | null;
  /** changes still waiting for the server, in the order they were sent */
  ops: Op[];
  changeError: Since | null;
  promoInput: string;
  promoError: Since | null;
  placing: boolean;
  orderStatus: string | null;
  orderError: string | null;
};

export type CartResult = { ok: true } | { ok: false; message: string };

const NO_CART: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

const START: CartState = {
  load: { status: "idle" },
  server: null,
  ops: [],
  changeError: null,
  promoInput: "",
  promoError: null,
  placing: false,
  orderStatus: null,
  orderError: null,
};

/** the cart every page shows: the server's answers, with the changes still in the air laid over them */
export function createCartStore() {
  let state: CartState = START;
  let counter = 0;
  const listeners = new Set<() => void>();

  const update = (f: (s: CartState) => CartState) => {
    state = f(state);
    for (const listener of listeners) listener();
  };

  /** sends one change: it shows at once, and comes back out if the server declines it */
  const run = (body: Body, call: () => Promise<Cart>, field: "change" | "promo" | null): Promise<CartResult> => {
    const seq = ++counter;
    update(s => ({ ...s, ops: [...s.ops, { ...body, seq } as Op] }));
    return call().then(
      (cart): CartResult => {
        update(s => ({
          ...s,
          server: cart,
          ops: s.ops.filter(o => o.seq !== seq),
          changeError: field === "change" && s.changeError && seq > s.changeError.since ? null : s.changeError,
          promoError: field === "promo" && s.promoError && seq > s.promoError.since ? null : s.promoError,
        }));
        return { ok: true };
      },
      (e): CartResult => {
        const message = messageOf(e);
        const since = counter;
        update(s => ({
          ...s,
          ops: s.ops.filter(o => o.seq !== seq),
          changeError: field === "change" ? { message, since } : s.changeError,
          promoError: field === "promo" ? { message, since } : s.promoError,
        }));
        return { ok: false, message };
      },
    );
  };

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getState: () => state,

    loadCart() {
      const status = state.load.status;
      if (status === "loading" || status === "ok") return;
      update(s => ({ ...s, load: { status: "loading" } }));
      fetchCart().then(
        cart => update(s => ({ ...s, load: { status: "ok" }, server: cart })),
        e => update(s => ({ ...s, load: { status: "error", message: messageOf(e) } })),
      );
    },

    setQty(sku: string, name: string, price: number, qty: number) {
      void run({ kind: "set", sku, name, price, qty }, () => setQuantity(sku, qty), "change");
    },

    setPromoInput(text: string) {
      update(s => ({ ...s, promoInput: text }));
    },

    applyCode(raw: string) {
      const code = raw.trim();
      if (code === "") return;
      void run({ kind: "promo", code }, () => applyPromo(code), "promo").then(r => {
        if (r.ok) update(s => (s.promoInput === raw ? { ...s, promoInput: "" } : s));
      });
    },

    removeCode() {
      void run({ kind: "promo", code: null }, () => removePromo(), "promo");
    },

    reorder(id: number, lines: Line[]): Promise<CartResult> {
      return run({ kind: "add", lines }, () => reorder(id), null);
    },

    place() {
      if (state.placing) return;
      update(s => ({ ...s, placing: true, orderStatus: null }));
      placeOrder().then(
        r =>
          update(s => ({
            ...s,
            placing: false,
            server: NO_CART,
            orderStatus: `order #${r.id} placed · ${usd(r.total)}`,
            orderError: null,
          })),
        e => update(s => ({ ...s, placing: false, orderError: messageOf(e) })),
      );
    },
  };
}

export type CartStore = ReturnType<typeof createCartStore>;

export const CartContext = createContext<CartStore | null>(null);

/** whether the buttons that change the cart may be used */
export function canChange(s: CartState): boolean {
  return s.load.status === "ok" && !s.placing;
}

function setLine(lines: Line[], sku: string, name: string, price: number, qty: number): Line[] {
  if (qty <= 0) return lines.filter(l => l.sku !== sku);
  if (!lines.some(l => l.sku === sku)) return [...lines, { sku, name, price, qty }];
  return lines.map(l => (l.sku === sku ? { ...l, qty } : l));
}

export type View = {
  server: Cart;
  /** the lines as shown: the server's with the changes in the air laid over */
  lines: Line[];
  count: number;
  pending: boolean;
  /** a promo being applied, until the server answers */
  applying: string | null;
  /** the promo shown as applied (not being applied or removed) */
  promo: string | null;
  promoApplied: boolean;
};

/** the cart as shown, or null while it has not loaded */
export function viewOf(s: CartState): View | null {
  const server = s.server;
  if (server === null) return null;
  let lines: Line[] = server.lines.map(l => ({ ...l }));
  const promoOps = s.ops.flatMap(o => (o.kind === "promo" ? [o] : []));
  const lastPromo = promoOps.at(-1);
  for (const op of s.ops) {
    if (op.kind === "set") {
      lines = setLine(lines, op.sku, op.name, op.price, op.qty);
    } else if (op.kind === "add") {
      for (const l of op.lines) {
        const have = lines.find(x => x.sku === l.sku)?.qty ?? 0;
        lines = setLine(lines, l.sku, l.name, l.price, have + l.qty);
      }
    }
  }
  return {
    server,
    lines,
    count: lines.reduce((n, l) => n + l.qty, 0),
    pending: s.ops.length > 0,
    applying: lastPromo?.code ?? null,
    promo: lastPromo ? lastPromo.code : server.promo,
    promoApplied: lastPromo === undefined && server.promo !== null,
  };
}

export function useCart() {
  const store = useContext(CartContext);
  if (store === null) throw new Error("useCart must be used inside CartContext");
  const state = useSyncExternalStore(store.subscribe, store.getState);
  return { store, state, view: viewOf(state) };
}
