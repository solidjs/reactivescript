// The shop's state and its rules. Contract draws `watch()`'s snapshots and calls the other exports on a press.
//
// The cart on screen is never stored. It is the server's last answer with every change that is still waiting replayed
// over it, in the order the changes were made. An answer replaces the base and takes its own change off the list, and a
// decline only takes the change off, so nothing has to be undone and answers may come in any order.
import * as api from './src/api.js';
import type { Aisle, Cart, Line, Order, Product } from './src/api.js';

type Page = 'shop' | 'cart' | 'orders';
type Change =
  | { kind: 'set'; line: Line }
  | { kind: 'promo'; code: string | null }
  | { kind: 'reorder'; lines: Line[] };
type Waiting = Change & { made: number };
type Failure = { message: string; at: number };
type Load<T> = { value: T | null; error: string | null };

type ProductRow = { sku: string; name: string; price: number; stock: number; inCart: number };
export type View = {
  page: string;
  // the cart
  cartReady: boolean;
  cartError: string | null;
  locked: boolean;
  count: number;
  lines: Line[];
  settled: boolean;
  subtotal: number;
  discount: number;
  delivery: number;
  total: number;
  promo: string | null;
  applying: string | null;
  placing: boolean;
  placed: { id: number; total: number } | null;
  changeError: string | null;
  promoError: string | null;
  orderError: string | null;
  // the shop page
  aisle: string;
  productsReady: boolean;
  productsError: string | null;
  products: ProductRow[];
  // the orders page
  ordersReady: boolean;
  ordersError: string | null;
  orders: { id: number; items: number; total: number; status: string }[];
  selected: { id: number; status: string } | null;
  detailReady: boolean;
  detailError: string | null;
  detailLines: Line[];
  cancelError: string | null;
  reorderError: string | null;
};

const loading = <T>(): Load<T> => ({ value: null, error: null });
const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// A clock of events: it tells whether a change was made before or after a decline.
let now = 0;

let page: Page = 'shop';

let cart = loading<Cart>();
/** false after an order, until the server has told what the emptied cart costs */
let amountsKnown = true;
let waiting: Waiting[] = [];
let placing = false;
let placed: { id: number; total: number } | null = null;
let changeError: Failure | null = null;
let promoError: Failure | null = null;
let orderError: Failure | null = null;

let aisle: Aisle = 'fruit';
let products = loading<Product[]>();

let orders = loading<Order[]>();
let selected: number | null = null;
let detail = loading<Line[]>();
/** orders cancelled here, answered or still waiting; kept across visits, so that an older list can't bring one back */
const cancelled = new Set<number>();
let cancelError: Failure | null = null;
let reorderError: Failure | null = null;

// --- Telling the page

let version = 0;
let wake: (() => void)[] = [];
function changed() {
  version++;
  const woken = wake;
  wake = [];
  for (const resolve of woken) resolve();
}

let started = false;
/** every state of the app, the newest one first */
export async function* watch(): AsyncGenerator<View> {
  if (!started) {
    started = true;
    loadCart();
    loadProducts();
  }
  let seen = -1;
  for (;;) {
    if (seen === version) await new Promise<void>(resolve => wake.push(resolve));
    seen = version;
    yield view();
  }
}

// --- The cart

function replay(base: Cart): { lines: Line[]; promo: string | null; applying: string | null } {
  let lines = base.lines.map(l => ({ ...l }));
  let promo = base.promo;
  let applying: string | null = null;
  for (const change of waiting) {
    if (change.kind === 'promo') {
      applying = change.code;
      if (change.code === null) promo = null;
    } else if (change.kind === 'set') {
      const { sku, qty } = change.line;
      const line = lines.find(l => l.sku === sku);
      if (qty <= 0) lines = lines.filter(l => l.sku !== sku);
      else if (line) line.qty = qty;
      else lines.push({ ...change.line });
    } else {
      for (const more of change.lines) {
        const line = lines.find(l => l.sku === more.sku);
        if (line) line.qty += more.qty;
        else lines.push({ ...more });
      }
    }
  }
  return { lines, promo, applying };
}

const shownLines = (): Line[] => (cart.value ? replay(cart.value).lines : []);
const canChange = (): boolean => cart.value !== null && !placing;

async function loadCart() {
  const load = (cart = loading<Cart>());
  changed();
  try {
    load.value = await api.fetchCart();
  } catch (e) {
    load.error = messageOf(e);
  }
  changed();
}

/** Sends a change that is on screen from now until its answer. Gives the error of a decline, or null. */
async function send(change: Change, call: () => Promise<Cart>): Promise<{ made: number; error: string | null }> {
  const sent: Waiting = { ...change, made: ++now };
  waiting.push(sent);
  changed();
  let error: string | null = null;
  try {
    // Answers arrive in the order the server handled the changes, so the last one to arrive is the newest cart.
    cart.value = await call();
    amountsKnown = true;
  } catch (e) {
    error = messageOf(e);
  }
  waiting = waiting.filter(w => w !== sent);
  changed();
  if (!amountsKnown) void askAmounts();
  return { made: sent.made, error };
}

/** An error after an answer: a decline shows its own, and an accepted change clears only an error older than itself. */
function after(shown: Failure | null, made: number, error: string | null): Failure | null {
  if (error !== null) return { message: error, at: ++now };
  return shown && shown.at < made ? null : shown;
}

let asking = false;
/** The server works out every amount, an emptied cart's included: ask for them, unless a change's answer brings them. */
async function askAmounts() {
  if (asking || waiting.length > 0) return;
  asking = true;
  const asked = now;
  let failed = false;
  try {
    const answer = await api.fetchCart();
    // A change made since may be newer than this answer.
    if (!amountsKnown && asked === now) {
      cart.value = answer;
      amountsKnown = true;
      changed();
    }
  } catch {
    failed = true;
  }
  asking = false;
  if (amountsKnown) return;
  if (failed) setTimeout(() => { if (!amountsKnown) void askAmounts(); }, 3000);
  else void askAmounts();
}

async function setQuantity(line: Line, qty: number) {
  const { made, error } = await send({ kind: 'set', line: { ...line, qty } }, () => api.setQuantity(line.sku, qty));
  changeError = after(changeError, made, error);
  changed();
}

export function retryCart(): boolean {
  if (cart.error !== null) void loadCart();
  return true;
}

export function addProduct(sku: string): boolean {
  const product = products.value?.find(p => p.sku === sku);
  if (!product || !canChange()) return false;
  const qty = shownLines().find(l => l.sku === sku)?.qty ?? 0;
  if (qty >= product.stock) return false;
  void setQuantity({ sku, name: product.name, price: product.price, qty }, qty + 1);
  return true;
}

/** one more or one less of a line */
export function stepLine(sku: string, by: number): boolean {
  const line = shownLines().find(l => l.sku === sku);
  if (!line || !canChange()) return false;
  void setQuantity(line, line.qty + by);
  return true;
}

export function removeLine(sku: string): boolean {
  const line = shownLines().find(l => l.sku === sku);
  if (!line || !canChange()) return false;
  void setQuantity(line, 0);
  return true;
}

/** Answers the code once the server accepts it, and "" when it does not. */
export async function applyPromo(typed: string): Promise<string> {
  const code = typed.trim();
  if (code === '' || !canChange()) return '';
  const { made, error } = await send({ kind: 'promo', code }, () => api.applyPromo(code));
  promoError = after(promoError, made, error);
  changed();
  return error === null ? code : '';
}

export function removePromo(): boolean {
  if (!canChange()) return false;
  const { promo, applying } = replay(cart.value!);
  if (promo === null || applying !== null) return false;
  void (async () => {
    const { made, error } = await send({ kind: 'promo', code: null }, () => api.removePromo());
    promoError = after(promoError, made, error);
    changed();
  })();
  return true;
}

export function placeOrder(): boolean {
  if (!canChange() || waiting.length > 0 || !amountsKnown || cart.value!.lines.length === 0) return false;
  void (async () => {
    placing = true;
    placed = null;
    const made = ++now;
    changed();
    let error: string | null = null;
    try {
      const order = await api.placeOrder();
      placed = { id: order.id, total: order.total };
      cart.value = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };
      amountsKnown = false;
    } catch (e) {
      error = messageOf(e);
    }
    placing = false;
    orderError = after(orderError, made, error);
    changed();
    if (!amountsKnown) void askAmounts();
  })();
  return true;
}

// --- The pages

export function openPage(next: string): boolean {
  if (next === page) return true;
  page = next as Page;
  // Both pages start afresh. An answer still on its way belongs to the load that is dropped here.
  aisle = 'fruit';
  products = loading();
  orders = loading();
  select(null);
  if (page === 'shop') void loadProducts();
  if (page === 'orders') void loadOrders();
  changed();
  return true;
}

async function loadProducts() {
  const load = (products = loading<Product[]>());
  changed();
  try {
    load.value = await api.fetchProducts(aisle);
  } catch (e) {
    load.error = messageOf(e);
  }
  changed();
}

export function chooseAisle(next: string): boolean {
  if (page !== 'shop' || next === aisle) return true;
  aisle = next as Aisle;
  void loadProducts();
  return true;
}

export function retryProducts(): boolean {
  if (page === 'shop' && products.error !== null) void loadProducts();
  return true;
}

async function loadOrders() {
  const load = (orders = loading<Order[]>());
  changed();
  try {
    load.value = await api.fetchOrders();
  } catch (e) {
    load.error = messageOf(e);
  }
  changed();
}

function select(id: number | null) {
  selected = id;
  detail = loading();
  cancelError = null;
  reorderError = null;
}

async function loadDetail(id: number) {
  const load = (detail = loading<Line[]>());
  changed();
  try {
    load.value = (await api.fetchOrder(id)).lines;
  } catch (e) {
    load.error = messageOf(e);
  }
  changed();
}

export function selectOrder(id: number): boolean {
  if (!orders.value?.some(o => o.id === id)) return false;
  if (id !== selected) select(id);
  else if (detail.error === null) return true; // pressing the same order again asks again only after a failure
  void loadDetail(id);
  return true;
}

const statusOf = (order: Order): string => (cancelled.has(order.id) ? 'cancelled' : order.status);

export function cancelOrder(id: number): boolean {
  const order = orders.value?.find(o => o.id === id);
  if (!order || statusOf(order) !== 'placed') return false;
  void (async () => {
    const made = ++now;
    cancelled.add(id);
    changed();
    let error: string | null = null;
    try {
      await api.cancelOrder(id);
    } catch (e) {
      error = messageOf(e);
      cancelled.delete(id);
    }
    orderAnswered(id, made, error, 'cancel');
  })();
  return true;
}

export function reorder(id: number): boolean {
  const lines = detail.value;
  if (id !== selected || !lines || !canChange()) return false;
  void (async () => {
    const { made, error } = await send({ kind: 'reorder', lines }, () => api.reorder(id));
    orderAnswered(id, made, error, 'reorder');
  })();
  return true;
}

/** A later cancel or reorder takes the place of both errors. An error shows only beside its own order. */
function orderAnswered(id: number, made: number, error: string | null, kind: 'cancel' | 'reorder') {
  cancelError = after(cancelError, made, null);
  reorderError = after(reorderError, made, null);
  if (error !== null && id === selected) {
    const failure = after(null, made, error);
    if (kind === 'cancel') cancelError = failure;
    else reorderError = failure;
  }
  changed();
}

// --- What is on screen

function view(): View {
  const base = cart.value;
  const shown = base ? replay(base) : { lines: [], promo: null, applying: null };
  const order = orders.value?.find(o => o.id === selected);
  return {
    page,
    cartReady: base !== null,
    cartError: cart.error,
    locked: !canChange(),
    count: shown.lines.reduce((n, l) => n + l.qty, 0),
    lines: shown.lines,
    settled: base !== null && waiting.length === 0 && amountsKnown,
    subtotal: base?.subtotal ?? 0,
    discount: base?.discount ?? 0,
    delivery: base?.delivery ?? 0,
    total: base?.total ?? 0,
    promo: shown.promo,
    applying: shown.applying,
    placing,
    placed,
    changeError: changeError?.message ?? null,
    promoError: promoError?.message ?? null,
    orderError: orderError?.message ?? null,
    aisle,
    productsReady: products.value !== null,
    productsError: products.error,
    products: (products.value ?? []).map(p => ({
      sku: p.sku, name: p.name, price: p.price, stock: p.stock,
      inCart: shown.lines.find(l => l.sku === p.sku)?.qty ?? 0,
    })),
    ordersReady: orders.value !== null,
    ordersError: orders.error,
    orders: (orders.value ?? []).map(o => ({ id: o.id, items: o.items, total: o.total, status: statusOf(o) })),
    selected: order ? { id: order.id, status: statusOf(order) } : null,
    detailReady: detail.value !== null,
    detailError: detail.error,
    detailLines: detail.value ?? [],
    cancelError: cancelError?.message ?? null,
    reorderError: reorderError?.message ?? null,
  };
}
