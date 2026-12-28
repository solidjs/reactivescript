// The shop's sources. Each read calls the backend in src/api.js. Each write calls the backend and keeps its outcome
// here, by its send number, for `settled` to report: the cart the server answered, or the server's message. `shownCart`
// lays the cart changes still out over the newest cart the server has answered, so a change shows at once on every
// page and until it is answered. A promo code is `""` when there is none.
import * as api from './src/api.js';
import type { Aisle } from './src/api.js';

type Line = { sku: string; name: string; price: number; qty: number };
type Cart = { lines: Line[]; promo: string; subtotal: number; discount: number; delivery: number; total: number; seq: number };
type Order = { id: number; items: number; total: number; status: string };

/** one write the app sent, as app.contract keeps it */
type Write = {
  n: number; kind: string; visit: number; pick: number;
  sku: string; name: string; price: number; qty: number; code: string; id: number; lines: Line[];
};
/** a write's outcome: the server's answer when it accepted it, else its message. `latest` is, for a declined write, the
 *  latest send of its kind out when it was declined, and `seq` orders answers (reads' and writes') as they arrived */
type Outcome = { n: number; kind: string; ok: boolean; message: string; latest: number; seq: number; cart: Cart };

const outcomes = new Map<number, Outcome>();
const latestOf: Record<string, number> = {};
// the kinds that share an error
const groupOf = (kind: string) => (kind === 'unpromo' ? 'promo' : kind);
let seq = 0;
const noCart: Cart = { lines: [], promo: '', subtotal: 0, discount: 0, delivery: 0, total: 0, seq: 0 };
const cartOf = (c: api.Cart): Cart => ({
  lines: c.lines.map((l) => ({ sku: l.sku, name: l.name, price: l.price, qty: l.qty })),
  promo: c.promo ?? '', subtotal: c.subtotal, discount: c.discount, delivery: c.delivery, total: c.total, seq: ++seq,
});
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function write(kind: string, n: number, call: Promise<api.Cart | null>): Promise<Outcome> {
  latestOf[groupOf(kind)] = Math.max(latestOf[groupOf(kind)] ?? 0, n);
  try {
    const r = await call;
    const cart = r ? cartOf(r) : noCart;
    const o: Outcome = { n, kind, ok: true, message: '', latest: 0, seq: r ? cart.seq : ++seq, cart };
    outcomes.set(n, o);
    return o;
  } catch (e) {
    outcomes.set(n, { n, kind, ok: false, message: messageOf(e), latest: latestOf[groupOf(kind)], seq: ++seq, cart: noCart });
    throw e;
  }
}

export async function fetchCart(): Promise<Cart> {
  return cartOf(await api.fetchCart());
}
export async function fetchProducts(aisle: string, visit: number) {
  return (await api.fetchProducts(aisle as Aisle)).map((p) => ({ sku: p.sku, name: p.name, price: p.price, stock: p.stock }));
}
export async function fetchOrders(visit: number) {
  const covers = [...outcomes.keys()];
  const rows: Order[] = (await api.fetchOrders()).map((o) => ({ id: o.id, items: o.items, total: o.total, status: o.status }));
  return { rows, covers };
}
export async function fetchOrder(id: number, visit: number) {
  const o = await api.fetchOrder(id);
  return { id: o.id, lines: o.lines.map((l) => ({ sku: l.sku, name: l.name, price: l.price, qty: l.qty })) };
}

/** the writes that have answered, refreshed by each reply */
export function settled(group: string): Outcome[] {
  return [...outcomes.values()].filter((o) => (group === 'cart') === (o.kind !== 'cancel'));
}

/** a change to the cart; its kind says which call */
export function change(n: number, kind: string, sku: string, qty: number, code: string, id: number) {
  const call = kind === 'qty' ? api.setQuantity(sku, qty)
    : kind === 'promo' ? api.applyPromo(code)
    : kind === 'unpromo' ? api.removePromo()
    : api.reorder(id);
  return write(kind, n, call);
}
export const cancel = (n: number, id: number) => write('cancel', n, api.cancelOrder(id).then(() => null));
export async function placeOrder() {
  const r = await api.placeOrder();
  return { id: r.id, total: r.total };
}

const CART_KINDS = ['qty', 'promo', 'unpromo', 'reorder'];
const pendingOf = (writes: Write[], done: Outcome[]) => {
  const answered = new Set(done.map((o) => o.n));
  return writes.filter((w) => CART_KINDS.includes(w.kind) && !answered.has(w.n));
};

function lay(lines: Line[], w: Write): Line[] {
  if (w.kind === 'qty') {
    if (w.qty === 0) return lines.filter((l) => l.sku !== w.sku);
    if (lines.some((l) => l.sku === w.sku)) return lines.map((l) => (l.sku === w.sku ? { ...l, qty: w.qty } : l));
    return [...lines, { sku: w.sku, name: w.name, price: w.price, qty: w.qty }];
  }
  if (w.kind === 'reorder') {
    const added = lines.map((l) => ({ ...l, qty: l.qty + w.lines.filter((a) => a.sku === l.sku).reduce((n, a) => n + a.qty, 0) }));
    return [...added, ...w.lines.filter((a) => !lines.some((l) => l.sku === a.sku))];
  }
  return lines;
}

/**
 * The cart as shown: the newest answer the server gave (to the cart read or to a change), with the changes still out
 * laid over it in the order they were made. `applying` is the code being applied while the last promo change still
 * out is an apply; `updating` is whether any change is out, so the server's amounts aren't for the cart on screen.
 */
export function shownCart(cart: Cart, writes: Write[], done: Outcome[]) {
  const base = done.filter((o) => o.ok && o.cart.seq > 0).reduce((b, o) => (o.cart.seq > b.seq ? o.cart : b), cart);
  const out = pendingOf(writes, done);
  let lines = base.lines;
  let promo = base.promo;
  let applying = '';
  for (const w of out) {
    lines = lay(lines, w);
    if (w.kind === 'promo') { promo = w.code; applying = w.code; }
    if (w.kind === 'unpromo') { promo = ''; applying = ''; }
  }
  return {
    lines, promo, applying, updating: out.length > 0,
    count: lines.reduce((n, l) => n + l.qty, 0),
    subtotal: base.subtotal, discount: base.discount, delivery: base.delivery, total: base.total,
  };
}
shownCart.pure = true;

/** each product with how many the cart as shown holds */
export function withCart(products: { sku: string; name: string; price: number; stock: number }[], shown: { lines: Line[] }) {
  return products.map((p) => ({ ...p, inCart: shown.lines.find((l) => l.sku === p.sku)?.qty ?? 0 }));
}
withCart.pure = true;

/** the list as shown: cancels still out, or accepted but not in the answer yet, show at once */
export function shownOrders(answer: { rows: Order[]; covers: number[] }, writes: Write[], done: Outcome[]): Order[] {
  const by = new Map(done.map((o) => [o.n, o]));
  const gone = writes
    .filter((w) => w.kind === 'cancel' && !answer.covers.includes(w.n) && by.get(w.n)?.ok !== false)
    .map((w) => w.id);
  return answer.rows.map((o) => (gone.includes(o.id) ? { ...o, status: 'cancelled' } : o));
}
shownOrders.pure = true;

/** what the promo input shows: it empties once the code it holds has been applied, until it is typed in again */
export function promoField(input: string, typedAt: number, writes: Write[], done: Outcome[]): string {
  const sent = new Map(writes.map((w) => [w.n, w]));
  const applied = done.some((o) => o.ok && o.kind === 'promo' && o.n > typedAt && sent.get(o.n)?.code === input);
  return applied ? '' : input;
}
promoField.pure = true;

/**
 * The error each kind of write shows: the last one of its kinds the server declined, while no write of its kinds has
 * started since; for the order detail's kinds, only while that order is still the one selected (`pick`) in this visit.
 */
export function writeErrors(writes: Write[], done: Outcome[], visit: number, pick: number) {
  const sent = new Map(writes.map((w) => [w.n, w]));
  const shown = (kinds: string[], scoped: boolean) => {
    const mine = writes.filter((w) => kinds.includes(w.kind));
    const failed = done.filter((o) => !o.ok && kinds.includes(o.kind)).sort((a, b) => a.seq - b.seq).at(-1);
    const w = failed && sent.get(failed.n);
    if (!failed || !w || (scoped && (w.visit !== visit || w.pick !== pick))) return '';
    return mine.every((x) => x.n <= failed.latest) ? failed.message : '';
  };
  return {
    change: shown(['qty'], false),
    promo: shown(['promo', 'unpromo'], false),
    cancel: shown(['cancel'], true),
    reorder: shown(['reorder'], true),
  };
}
writeErrors.pure = true;
