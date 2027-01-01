import * as api from './src/api.js';

// The cart is kept here, not in Contract: every change is shown at once as an overlay on the
// server's last answer, and each write is sent straight away. The server may handle writes in a
// different order from the one they were sent, so each answer replaces the last one as it lands.

type Ln = { sku: string; name: string; price: number; qty: number };
type Cart = { lines: Ln[]; promo: string | null; subtotal: number; discount: number; delivery: number; total: number };
type Product = { sku: string; name: string; price: number; stock: number };
type Order = { id: number; items: number; total: number; status: string };

// A change that the server has not answered yet, in the order it was made.
type Op = { kind: string; at: number; sku: string; name: string; price: number; qty: number; code: string; lines: Ln[] };

export type CartView = {
  ready: boolean;
  loadError: string;
  count: number;
  lines: Ln[];
  updating: boolean;
  subtotal: number;
  discount: number;
  delivery: number;
  total: number;
  hasPromo: boolean;
  promoLabel: string;
  promoRemovable: boolean;
  promoError: string;
  changeError: string;
  locked: boolean;
  canPlace: boolean;
  orderState: string;
  orderId: number;
  orderTotal: number;
  orderError: string;
};

let clock = 0;          // orders every change and every decline, so "made after" can be tested
let version = 0;        // bumped on every change of the cart, so the view is sent again
let wake: (() => void) | null = null;
let started = false;
let loaded = false;
let loadError = '';
let served: Cart | null = null;
let ops: Op[] = [];
let changeError = '';
let changeErrAt = 0;
let promoError = '';
let placing = false;
let orderState = '';
let orderId = 0;
let orderTotal = 0;
let orderError = '';

function bump(): void {
  version++;
  const w = wake;
  wake = null;
  if (w) w();
}

function newOp(kind: string, fields: Partial<Op>): Op {
  clock++;
  return { kind, at: clock, sku: '', name: '', price: 0, qty: 0, code: '', lines: [], ...fields };
}

function addOp(o: Op): void {
  ops.push(o);
  bump();
}

function dropOp(o: Op): void {
  ops = ops.filter(x => x !== o);
}

/** the cart as the screen shows it: the server's last answer with the changes still in the air on top */
function shown(): { lines: Ln[]; promo: string | null } {
  const lines: Ln[] = served ? served.lines.map(l => ({ ...l })) : [];
  let promo: string | null = served ? served.promo : null;
  for (const o of ops) {
    if (o.kind === 'qty') {
      const i = lines.findIndex(l => l.sku === o.sku);
      if (o.qty <= 0) {
        if (i >= 0) lines.splice(i, 1);
      } else if (i >= 0) {
        lines[i] = { ...lines[i], qty: o.qty };
      } else {
        lines.push({ sku: o.sku, name: o.name, price: o.price, qty: o.qty });
      }
    } else if (o.kind === 'reorder') {
      for (const want of o.lines) {
        const i = lines.findIndex(l => l.sku === want.sku);
        if (i >= 0) lines[i] = { ...lines[i], qty: lines[i].qty + want.qty };
        else lines.push({ ...want });
      }
    } else if (o.kind === 'promo') {
      promo = o.code;
    } else if (o.kind === 'unpromo') {
      promo = null;
    }
  }
  return { lines: lines.filter(l => l.qty > 0), promo };
}

function view(): CartView {
  const s = shown();
  const ready = loaded && served !== null;
  const updating = ops.length > 0;
  const promoOps = ops.filter(o => o.kind === 'promo' || o.kind === 'unpromo');
  const last = promoOps.length > 0 ? promoOps[promoOps.length - 1] : null;
  const applying = last !== null && last.kind === 'promo';
  const c = served;
  let promoLabel = 'no promo';
  if (applying && last) promoLabel = `applying ${last.code}…`;
  else if (s.promo !== null) promoLabel = `promo ${s.promo}`;
  return {
    ready,
    loadError,
    count: s.lines.reduce((n, l) => n + l.qty, 0),
    lines: s.lines,
    updating,
    subtotal: c ? c.subtotal : 0,
    discount: c ? c.discount : 0,
    delivery: c ? c.delivery : 0,
    total: c ? c.total : 0,
    hasPromo: s.promo !== null,
    promoLabel,
    promoRemovable: s.promo !== null && !applying,
    promoError,
    changeError,
    locked: !ready || placing,
    canPlace: ready && s.lines.length > 0 && !updating && !placing,
    orderState: placing ? 'placing' : orderState,
    orderId,
    orderTotal,
    orderError,
  };
}

function loadCart(): void {
  loaded = false;
  loadError = '';
  bump();
  api.fetchCart().then(
    c => { served = c; loaded = true; bump(); },
    (e: Error) => { loadError = `cart error: ${e.message}`; bump(); });
}

/** the cart as the screen shows it, sent again on every change (the Contract resource reads it) */
export async function* cartView(): AsyncGenerator<CartView, void, unknown> {
  if (!started) {
    started = true;
    loadCart();
  }
  let seen = -1;
  for (;;) {
    if (seen !== version) {
      seen = version;
      yield view();
    } else {
      await new Promise<void>(resolve => { wake = () => resolve(); });
    }
  }
}

export function retryCart(): boolean {
  loadCart();
  return true;
}

/** sets the quantity of one product in the cart; `0` takes it out */
export function setQty(sku: string, name: string, price: number, qty: number): boolean {
  const o = newOp('qty', { sku, name, price, qty });
  addOp(o);
  api.setQuantity(sku, qty).then(
    c => {
      served = c;
      dropOp(o);
      if (o.at > changeErrAt) changeError = '';
      bump();
    },
    (e: Error) => {
      dropOp(o);
      clock++;
      changeErrAt = clock;
      changeError = `change error: ${e.message}`;
      bump();
    });
  return true;
}

export function promoApply(code: string): Promise<boolean> {
  const o = newOp('promo', { code });
  promoError = '';
  addOp(o);
  return api.applyPromo(code).then(
    c => { served = c; dropOp(o); bump(); return true; },
    (e: Error) => { dropOp(o); promoError = `promo error: ${e.message}`; bump(); return false; });
}

export function promoRemove(): Promise<boolean> {
  const o = newOp('unpromo', {});
  promoError = '';
  addOp(o);
  return api.removePromo().then(
    c => { served = c; dropOp(o); bump(); return true; },
    (e: Error) => { dropOp(o); promoError = `promo error: ${e.message}`; bump(); return false; });
}

export function reorderCart(id: number, lines: Ln[]): Promise<boolean> {
  const o = newOp('reorder', { lines: lines.map(l => ({ ...l })) });
  addOp(o);
  return api.reorder(id).then(
    c => { served = c; dropOp(o); bump(); return true; },
    (e: Error) => { dropOp(o); bump(); throw e; });
}

export function placeOrder(): Promise<boolean> {
  placing = true;
  orderState = '';
  orderError = '';
  bump();
  return api.placeOrder().then(
    r => {
      placing = false;
      orderState = 'placed';
      orderId = r.id;
      orderTotal = r.total;
      served = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };
      bump();
      return true;
    },
    (e: Error) => {
      placing = false;
      orderError = `order error: ${e.message}`;
      bump();
      return false;
    });
}

export function listProducts(aisle: string): Promise<Product[]> {
  return api.fetchProducts(aisle as api.Aisle);
}

export function listOrders(): Promise<Order[]> {
  return api.fetchOrders();
}

export function orderDetail(id: number): Promise<{ id: number; lines: Ln[] }> {
  return api.fetchOrder(id);
}

export function cancelOrder(id: number): Promise<{ id: number; status: string }> {
  return api.cancelOrder(id);
}
