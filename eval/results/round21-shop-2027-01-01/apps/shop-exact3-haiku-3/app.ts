import * as api from './src/api.js';

// The shop's state. Contract draws what `snapshot` yields and calls the exported functions below.
// The cart is the server's last answer plus the changes still in the air, applied in the order they were made.

type Aisle = 'fruit' | 'bakery' | 'dairy';
type Product = { sku: string; name: string; price: number; stock: number };
type Line = { sku: string; name: string; price: number; qty: number };
type Cart = { lines: Line[]; promo: string | null; subtotal: number; discount: number; delivery: number; total: number };
type Order = { id: number; items: number; total: number; status: 'placed' | 'cancelled' };

/** a cart change sent to the server and not answered yet */
type Op = {
  id: number;
  at: number;
  kind: 'set' | 'promo' | 'reorder';
  sku?: string; name?: string; price?: number; qty?: number; // set: the line's quantity becomes qty
  code?: string | null;                                       // promo: the code, or null to remove it
  lines?: Line[];                                             // reorder: the order's lines are added
};

type Row = { rid: string; label: string; num: number; ok: boolean };

type Screen = {
  screenName: string;
  cartCount: string;
  changeError: string;
  aisle: string;
  productsState: string;
  productsError: string;
  products: Row[];
  cartState: string;
  cartError: string;
  lines: Row[];
  canChange: boolean;
  canPlace: boolean;
  canApply: boolean;
  canRemovePromo: boolean;
  promoText: string;
  promoLine: string;
  promoError: string;
  showDiscount: boolean;
  subtotal: string;
  discount: string;
  delivery: string;
  total: string;
  orderStatus: string;
  orderError: string;
  ordersState: string;
  ordersError: string;
  orders: Row[];
  detailText: string;
  detailState: string;
  detailError: string;
  detailLines: Row[];
  canCancel: boolean;
  cancelError: string;
  canReorder: boolean;
  reorderError: string;
};

const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

// a clock that orders the changes and the declines, so an error can tell which changes came after it
let clock = 0;
let nextOp = 1;

// wakes the snapshot generator when something changed
let version = 0;
let wake: (() => void) | null = null;
let started = false;

let screenName = 'shop';

// shop
let aisle: Aisle = 'fruit';
let prodState: 'loading' | 'ok' | 'error' = 'loading';
let prodError = '';
let prodItems: Product[] = [];
let prodToken = 0;

// cart (shared by every page)
let cartState: 'loading' | 'ok' | 'error' = 'loading';
let cartError = '';
let confirmed: Cart | null = null; // the server's last answer
let stale = false;                 // true after an order, until the server's empty cart arrives
let ops: Op[] = [];
let placing = false;
let changeError = '';
let changeErrorAt = 0;
let promoText = '';
let promoError = '';
let promoErrorAt = 0;
let orderStatus = '';
let orderError = '';
let orderErrorAt = 0;

// orders (discarded when the page is left)
let ordersState: 'loading' | 'ok' | 'error' = 'loading';
let ordersError = '';
let orders: Order[] = [];
let ordersVisit = 0;
let cancelling = new Set<number>();
let cancelled = new Set<number>();
let selected: number | null = null;
let detailState: 'none' | 'loading' | 'ok' | 'error' = 'none';
let detailError = '';
let detailLines: Line[] = [];
let detailToken = 0;
let cancelError = '';
let cancelErrorAt = 0;
let reorderError = '';
let reorderErrorAt = 0;

function notify() {
  version++;
  const w = wake;
  wake = null;
  if (w) w();
}

function qtyIn(lines: Line[], sku: string) {
  const line = lines.find(l => l.sku === sku);
  return line ? line.qty : 0;
}

/** the cart as it will read once the changes in the air have landed */
function shown(): { lines: Line[]; promo: string | null } | null {
  if (!confirmed) return null;
  const lines = confirmed.lines.map(l => ({ ...l }));
  let promo = confirmed.promo;
  for (const op of ops) {
    if (op.kind === 'set') {
      const i = lines.findIndex(l => l.sku === op.sku);
      if (op.qty === 0) {
        if (i >= 0) lines.splice(i, 1);
      } else if (i >= 0) {
        lines[i].qty = op.qty!;
      } else {
        lines.push({ sku: op.sku!, name: op.name!, price: op.price!, qty: op.qty! });
      }
    } else if (op.kind === 'promo') {
      promo = op.code ?? null;
    } else {
      for (const l of op.lines ?? []) {
        const i = lines.findIndex(x => x.sku === l.sku);
        if (i >= 0) lines[i].qty += l.qty;
        else lines.push({ ...l });
      }
    }
  }
  return { lines, promo };
}

function canChange() {
  return cartState === 'ok' && !placing;
}

function totalsKnown() {
  return cartState === 'ok' && confirmed !== null && !stale && ops.length === 0;
}

function statusOf(o: Order) {
  return cancelled.has(o.id) || cancelling.has(o.id) ? 'cancelled' : o.status;
}

function build(): Screen {
  const cart = shown();
  const lines = cart ? cart.lines : [];
  const known = totalsKnown();
  const c = confirmed;
  const units = lines.reduce((n, l) => n + l.qty, 0);

  const promoOps = ops.filter(o => o.kind === 'promo');
  const pendingPromo = promoOps.length ? promoOps[promoOps.length - 1] : null;
  let promoLine = 'no promo';
  let canRemovePromo = false;
  if (pendingPromo) {
    promoLine = pendingPromo.code ? `applying ${pendingPromo.code}…` : 'no promo';
  } else if (c && c.promo) {
    promoLine = `promo ${c.promo}`;
    canRemovePromo = canChange();
  }

  const products: Row[] = prodState === 'ok'
    ? prodItems.map(p => {
        const q = qtyIn(lines, p.sku);
        return {
          rid: p.sku,
          label: `${p.name} · ${usd(p.price)} · ${p.stock} left${q ? ` · in cart: ${q}` : ''}`,
          num: 0,
          ok: canChange() && q < p.stock,
        };
      })
    : [];

  const lineRows: Row[] = lines.map(l => ({
    rid: l.sku,
    label: `${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`,
    num: l.qty,
    ok: canChange(),
  }));

  const amount = (label: string, f: (x: Cart) => string) =>
    known && c ? `${label} ${f(c)}` : `${label} updating…`;

  const orderRows: Row[] = orders.map(o => ({
    rid: String(o.id),
    label: `#${o.id} · ${o.items} items · ${usd(o.total)} · ${statusOf(o)}`,
    num: o.id,
    ok: true,
  }));
  const sel = selected === null ? undefined : orders.find(o => o.id === selected);
  let detailText = '';
  if (selected === null) detailText = 'select an order';
  else if (detailState === 'loading') detailText = 'loading order';
  else if (detailState === 'ok' && sel) detailText = `order #${sel.id} · ${statusOf(sel)}`;

  return {
    screenName,
    cartCount: cart ? `cart (${units})` : 'cart',
    changeError,
    aisle,
    productsState: prodState,
    productsError: prodError,
    products,
    cartState,
    cartError,
    lines: lineRows,
    canChange: canChange(),
    canPlace: lines.length > 0 && known && !placing,
    canApply: canChange(),
    canRemovePromo,
    promoText,
    promoLine,
    promoError,
    showDiscount: cart !== null && cart.promo !== null,
    subtotal: amount('subtotal', x => usd(x.subtotal)),
    discount: amount('discount', x => `-${usd(x.discount)}`),
    delivery: amount('delivery', x => usd(x.delivery)),
    total: amount('total', x => usd(x.total)),
    orderStatus,
    orderError,
    ordersState,
    ordersError,
    orders: orderRows,
    detailText,
    detailState,
    detailError,
    detailLines: detailState === 'ok'
      ? detailLines.map(l => ({ rid: l.sku, label: `${l.name} × ${l.qty}`, num: l.qty, ok: true }))
      : [],
    canCancel: detailState === 'ok' && !!sel && statusOf(sel) === 'placed',
    cancelError,
    canReorder: detailState === 'ok' && canChange(),
    reorderError,
  };
}

// ---- the cart

function loadCart() {
  api.fetchCart().then(
    cart => {
      confirmed = cart;
      cartState = 'ok';
      cartError = '';
      notify();
    },
    err => {
      cartState = 'error';
      cartError = `cart error: ${msg(err)}`;
      notify();
    },
  );
}

/** sets the line's quantity to `qty`, at once on screen and then on the server */
function issueSet(sku: string, name: string, price: number, qty: number) {
  const op: Op = { id: nextOp++, at: ++clock, kind: 'set', sku, name, price, qty };
  ops.push(op);
  notify();
  api.setQuantity(sku, qty).then(
    cart => {
      ops = ops.filter(o => o !== op);
      confirmed = cart;
      stale = false;
      if (op.at > changeErrorAt) changeError = '';
      notify();
    },
    err => {
      ops = ops.filter(o => o !== op);
      changeError = `change error: ${msg(err)}`;
      changeErrorAt = ++clock;
      notify();
    },
  );
}

export async function changeQty(sku: string, delta: number): Promise<boolean> {
  if (!canChange()) return false;
  const line = (shown()?.lines ?? []).find(l => l.sku === sku);
  if (line) {
    issueSet(sku, line.name, line.price, Math.max(0, line.qty + delta));
    return true;
  }
  const product = prodItems.find(p => p.sku === sku);
  if (!product || delta <= 0) return false;
  issueSet(sku, product.name, product.price, delta);
  return true;
}

export async function removeLine(sku: string): Promise<boolean> {
  if (!canChange()) return false;
  const line = (shown()?.lines ?? []).find(l => l.sku === sku);
  if (!line) return false;
  issueSet(sku, line.name, line.price, 0);
  return true;
}

export async function setPromoText(text: string): Promise<boolean> {
  promoText = text;
  notify();
  return true;
}

function issuePromo(code: string | null) {
  const op: Op = { id: nextOp++, at: ++clock, kind: 'promo', code };
  ops.push(op);
  notify();
  const answer = code === null ? api.removePromo() : api.applyPromo(code);
  answer.then(
    cart => {
      ops = ops.filter(o => o !== op);
      confirmed = cart;
      stale = false;
      if (code !== null && promoText.trim() === code) promoText = '';
      if (op.at > promoErrorAt) promoError = '';
      notify();
    },
    err => {
      ops = ops.filter(o => o !== op);
      promoError = `promo error: ${msg(err)}`;
      promoErrorAt = ++clock;
      notify();
    },
  );
}

export async function applyPromoCode(): Promise<boolean> {
  const code = promoText.trim();
  if (!canChange() || code === '') return false;
  issuePromo(code);
  return true;
}

export async function removePromoCode(): Promise<boolean> {
  if (!canChange()) return false;
  issuePromo(null);
  return true;
}

export async function placeOrderNow(): Promise<boolean> {
  const cart = shown();
  if (!cart || cart.lines.length === 0 || !totalsKnown() || placing) return false;
  placing = true;
  orderStatus = 'placing order…';
  const at = ++clock;
  notify();
  api.placeOrder().then(
    res => {
      placing = false;
      orderStatus = `order #${res.id} placed · ${usd(res.total)}`;
      if (at > orderErrorAt) orderError = '';
      confirmed = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };
      stale = true;
      notify();
      // the cart on the server is empty now; its totals are the server's, so ask for them
      api.fetchCart().then(
        cart => {
          confirmed = cart;
          stale = false;
          notify();
        },
        () => {},
      );
    },
    err => {
      placing = false;
      orderStatus = '';
      orderError = `order error: ${msg(err)}`;
      orderErrorAt = ++clock;
      notify();
    },
  );
  return true;
}

export async function retryCart(): Promise<boolean> {
  cartState = 'loading';
  cartError = '';
  notify();
  loadCart();
  return true;
}

// ---- the shop

function loadProducts() {
  const token = ++prodToken;
  prodState = 'loading';
  prodError = '';
  prodItems = [];
  notify();
  api.fetchProducts(aisle).then(
    items => {
      if (token !== prodToken) return;
      prodItems = items;
      prodState = 'ok';
      notify();
    },
    err => {
      if (token !== prodToken) return;
      prodState = 'error';
      prodError = `error: ${msg(err)}`;
      notify();
    },
  );
}

export async function chooseAisle(name: string): Promise<boolean> {
  if (name !== 'fruit' && name !== 'bakery' && name !== 'dairy') return false;
  if (name === aisle) return true;
  aisle = name;
  loadProducts();
  return true;
}

export async function retryProducts(): Promise<boolean> {
  loadProducts();
  return true;
}

// ---- the orders

function loadOrders() {
  const visit = ordersVisit;
  api.fetchOrders().then(
    list => {
      if (visit !== ordersVisit) return;
      orders = list;
      ordersState = 'ok';
      notify();
    },
    err => {
      if (visit !== ordersVisit) return;
      ordersState = 'error';
      ordersError = `orders error: ${msg(err)}`;
      notify();
    },
  );
}

function enterOrders() {
  ordersVisit++;
  screenName = 'orders';
  ordersState = 'loading';
  ordersError = '';
  orders = [];
  selected = null;
  detailState = 'none';
  detailError = '';
  detailLines = [];
  detailToken++;
  cancelling.clear();
  cancelled.clear();
  cancelError = '';
  reorderError = '';
  loadOrders();
}

export async function selectOrder(id: number): Promise<boolean> {
  if (screenName !== 'orders' || selected === id) return false;
  selected = id;
  cancelError = '';
  reorderError = '';
  detailState = 'loading';
  detailError = '';
  detailLines = [];
  const token = ++detailToken;
  notify();
  api.fetchOrder(id).then(
    o => {
      if (token !== detailToken) return;
      detailLines = o.lines;
      detailState = 'ok';
      notify();
    },
    err => {
      if (token !== detailToken) return;
      detailState = 'error';
      detailError = `order error: ${msg(err)}`;
      notify();
    },
  );
  return true;
}

export async function cancelSelected(): Promise<boolean> {
  const id = selected;
  const sel = orders.find(o => o.id === id);
  if (id === null || !sel || detailState !== 'ok' || statusOf(sel) !== 'placed') return false;
  const visit = ordersVisit;
  const at = ++clock;
  cancelling.add(id);
  notify();
  api.cancelOrder(id).then(
    () => {
      cancelling.delete(id);
      cancelled.add(id);
      if (visit === ordersVisit && at > cancelErrorAt) cancelError = '';
      notify();
    },
    err => {
      cancelling.delete(id);
      if (visit === ordersVisit && selected === id) {
        cancelError = `cancel error: ${msg(err)}`;
        cancelErrorAt = ++clock;
      }
      notify();
    },
  );
  return true;
}

export async function reorderSelected(): Promise<boolean> {
  const id = selected;
  if (id === null || detailState !== 'ok' || !canChange()) return false;
  const visit = ordersVisit;
  const op: Op = {
    id: nextOp++,
    at: ++clock,
    kind: 'reorder',
    lines: detailLines.map(l => ({ ...l })),
  };
  ops.push(op);
  notify();
  api.reorder(id).then(
    cart => {
      ops = ops.filter(o => o !== op);
      confirmed = cart;
      stale = false;
      if (visit === ordersVisit && op.at > reorderErrorAt) reorderError = '';
      notify();
    },
    err => {
      ops = ops.filter(o => o !== op);
      if (visit === ordersVisit && selected === id) {
        reorderError = `reorder error: ${msg(err)}`;
        reorderErrorAt = ++clock;
      }
      notify();
    },
  );
  return true;
}

export async function openPage(name: string): Promise<boolean> {
  if (name === screenName) return true;
  if (name === 'shop') {
    screenName = 'shop';
    aisle = 'fruit';
    loadProducts();
  } else if (name === 'cart') {
    screenName = 'cart';
    notify();
  } else if (name === 'orders') {
    enterOrders();
  } else {
    return false;
  }
  notify();
  return true;
}

/** what Contract draws: the app loads its cart and its first aisle here, then yields the screen on every change */
export async function* snapshot(): AsyncGenerator<Screen> {
  if (!started) {
    started = true;
    loadCart();
    loadProducts();
  }
  let seen = -1;
  for (;;) {
    if (seen !== version) {
      seen = version;
      yield build();
    } else {
      await new Promise<void>(resolve => {
        wake = resolve;
      });
    }
  }
}
