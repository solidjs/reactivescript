import * as api from './src/api.js';

// The cart lives here for the whole visit: the last cart the server answered, plus every change it has not
// answered yet. What the pages show is always worked out from those two, so a declined change simply drops out.

type Aisle = 'fruit' | 'bakery' | 'dairy';
type Product = { sku: string; name: string; price: number; stock: number };
type Line = { sku: string; name: string; price: number; qty: number };
type Cart = { lines: Line[]; promo: string | null; subtotal: number; discount: number; delivery: number; total: number };
type Order = { id: number; items: number; total: number; status: string };
type Shop = {
  cart: 'loading' | 'failed' | 'ready';
  cartError: string;
  lines: Line[];
  count: number;
  promo: string | null;
  applying: string | null;
  subtotal: number;
  discount: number;
  delivery: number;
  total: number;
  updating: boolean;
  placing: boolean;
  placed: { id: number; total: number } | null;
  changeError: string | null;
  promoError: string | null;
  orderError: string | null;
  cancelled: number[];
  cancelError: string | null;
  reorderError: string | null;
};

type Effect =
  | { kind: 'quantity'; line: Line }
  | { kind: 'apply'; code: string }
  | { kind: 'unapply' }
  | { kind: 'reorder'; lines: Line[] };
type Change = { at: number; effect: Effect };
/** `at` is when the decline arrived: only something asked after that can clear it. */
type Decline = { at: number; message: string };
type Slot = 'change' | 'promo' | 'order' | 'cancel' | 'reorder';

const RELOAD_MS = 3000;

let status: Shop['cart'] = 'loading';
let cartError = '';
let server: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };
/** An accepted order emptied the cart, and the server's amounts for the empty cart are not known yet. */
let amountsUnknown = false;
let changes: Change[] = [];
let clock = 0;
let placing = false;
let placed: Shop['placed'] = null;
let selected: number | null = null;
const cancelled = new Set<number>();
const declines: Partial<Record<Slot, Decline>> = {};

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

// What the pages show

function setLine(lines: Line[], line: Line): Line[] {
  if (line.qty <= 0) return lines.filter(l => l.sku !== line.sku);
  return lines.some(l => l.sku === line.sku)
    ? lines.map(l => (l.sku === line.sku ? { ...l, qty: line.qty } : l))
    : [...lines, line];
}

const quantityOf = (lines: Line[], sku: string) => lines.find(l => l.sku === sku)?.qty ?? 0;

function shown() {
  let lines = server.lines;
  let promo = server.promo;
  let applying: string | null = null;
  for (const { effect } of changes) {
    if (effect.kind === 'quantity') lines = setLine(lines, effect.line);
    else if (effect.kind === 'apply') applying = effect.code;
    else if (effect.kind === 'unapply') promo = applying = null;
    else for (const l of effect.lines) lines = setLine(lines, { ...l, qty: quantityOf(lines, l.sku) + l.qty });
  }
  return { lines, promo, applying };
}

function snapshot(): Shop {
  const { lines, promo, applying } = shown();
  return {
    cart: status,
    cartError,
    lines,
    count: lines.reduce((n, l) => n + l.qty, 0),
    promo,
    applying,
    subtotal: server.subtotal,
    discount: server.discount,
    delivery: server.delivery,
    total: server.total,
    updating: changes.length > 0 || amountsUnknown,
    placing,
    placed,
    changeError: declines.change?.message ?? null,
    promoError: declines.promo?.message ?? null,
    orderError: declines.order?.message ?? null,
    cancelled: [...cancelled],
    cancelError: declines.cancel?.message ?? null,
    reorderError: declines.reorder?.message ?? null,
  };
}

const readers = new Set<ReadableStreamDefaultController<Shop>>();
let opened = false;

function publish() {
  for (const reader of readers) reader.enqueue(snapshot());
}

/** The shop as shown now, and again after each change. */
function openShop(): ReadableStream<Shop> {
  if (!opened) {
    opened = true;
    void loadCart();
  }
  let own: ReadableStreamDefaultController<Shop>;
  return new ReadableStream<Shop>({
    start(controller) {
      own = controller;
      readers.add(own);
      own.enqueue(snapshot());
    },
    cancel() {
      readers.delete(own);
    },
  });
}

// A resource follows a `ReadableStream` of replies, but the build's signature check only knows a single reply.
export const shop = openShop as unknown as () => Promise<Shop>;

// Declines

function decline(slot: Slot, error: unknown) {
  declines[slot] = { at: clock, message: messageOf(error) };
}

/** Something asked at `at` was answered: the declines that came before it was asked are over. */
function settle(at: number, ...slots: Slot[]) {
  for (const slot of slots) {
    const old = declines[slot];
    if (old && at >= old.at) delete declines[slot];
  }
}

// The cart

async function loadCart() {
  status = 'loading';
  publish();
  try {
    server = await api.fetchCart();
    status = 'ready';
  } catch (error) {
    cartError = messageOf(error);
    status = 'failed';
  }
  publish();
}

export function retryCart(): boolean {
  if (status === 'failed') void loadCart();
  return true;
}

let reloading = false;

/** Ask for the amounts of the cart an order emptied. A change's answer brings them too, so one sent meanwhile wins. */
async function reloadAmounts() {
  if (!amountsUnknown || reloading || changes.length > 0) return;
  reloading = true;
  const asked = clock;
  let failed = false;
  try {
    const cart = await api.fetchCart();
    if (amountsUnknown && clock === asked) {
      server = cart;
      amountsUnknown = false;
      publish();
    }
  } catch {
    failed = true;
  }
  reloading = false;
  if (failed) setTimeout(reloadAmounts, RELOAD_MS);
  else void reloadAmounts();
}

const open = () => status === 'ready' && !placing;

/** Show a change, ask the server for it, and settle it with the answer. Resolves to whether it was accepted. */
async function change(
  effect: Effect,
  ask: () => Promise<Cart>,
  clears: Slot[],
  declined: (error: unknown) => void,
): Promise<boolean> {
  const mine: Change = { at: clock++, effect };
  changes = [...changes, mine];
  publish();
  let accepted = false;
  try {
    server = await ask();
    amountsUnknown = false;
    accepted = true;
    settle(mine.at, ...clears);
  } catch (error) {
    declined(error);
  }
  changes = changes.filter(c => c !== mine);
  publish();
  void reloadAmounts();
  return accepted;
}

function setQuantity(line: Line) {
  void change({ kind: 'quantity', line }, () => api.setQuantity(line.sku, line.qty), ['change'], e => decline('change', e));
}

export function addProduct(product: Product): boolean {
  const qty = quantityOf(shown().lines, product.sku);
  if (open() && qty < product.stock) {
    setQuantity({ sku: product.sku, name: product.name, price: product.price, qty: qty + 1 });
  }
  return true;
}

/** Add `by` to a line of the cart as shown. */
export function stepLine(sku: string, by: number): boolean {
  const line = shown().lines.find(l => l.sku === sku);
  if (open() && line) setQuantity({ ...line, qty: line.qty + by });
  return true;
}

export function removeLine(sku: string): boolean {
  const line = shown().lines.find(l => l.sku === sku);
  if (open() && line) setQuantity({ ...line, qty: 0 });
  return true;
}

/** Answers once the server has, so that the page can empty the input. */
export async function applyCode(code: string): Promise<{ accepted: boolean; code: string }> {
  if (!open()) return { accepted: false, code };
  const ask = () => api.applyPromo(code);
  return { accepted: await change({ kind: 'apply', code }, ask, ['promo'], e => decline('promo', e)), code };
}

export function removeCode(): boolean {
  if (open() && shown().promo !== null) {
    void change({ kind: 'unapply' }, api.removePromo, ['promo'], e => decline('promo', e));
  }
  return true;
}

/** Answers once the server has: whether there is a new order. */
export async function placeOrder(): Promise<boolean> {
  if (!open() || changes.length > 0 || amountsUnknown || server.lines.length === 0) return false;
  const at = clock++;
  placing = true;
  placed = null;
  publish();
  let accepted = false;
  try {
    placed = await api.placeOrder();
    server = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };
    amountsUnknown = true;
    settle(at, 'order');
    accepted = true;
  } catch (error) {
    decline('order', error);
  }
  placing = false;
  publish();
  void reloadAmounts();
  return accepted;
}

// Orders

/** A read's error is part of its answer: the message of a thrown one reaches the page with the source's name in it. */
async function read<T extends object>(ask: () => Promise<T>, none: T): Promise<T & { error: string | null }> {
  try {
    return { ...(await ask()), error: null };
  } catch (error) {
    return { ...none, error: messageOf(error) };
  }
}

export const loadProducts = (aisle: string): Promise<{ products: Product[]; error: string | null }> =>
  read(async () => ({ products: await api.fetchProducts(aisle as Aisle) }), { products: [] });
export const loadOrders = (): Promise<{ orders: Order[]; error: string | null }> =>
  read(async () => ({ orders: await api.fetchOrders() }), { orders: [] });
export const loadOrder = (id: number): Promise<{ id: number; lines: Line[]; error: string | null }> =>
  read(() => api.fetchOrder(id), { id, lines: [] });

/** The order the page shows. Its errors belong to it, so they go when another (or none) is selected. */
function watch(id: number | null) {
  selected = id;
  delete declines.cancel;
  delete declines.reorder;
  publish();
}

export function watchOrder(id: number): boolean {
  watch(id);
  return true;
}

export function leaveOrder(): boolean {
  watch(null);
  return true;
}

export function cancelOrder(id: number): boolean {
  if (!cancelled.has(id)) void cancel(id);
  return true;
}

/** An order's decline shows only beside that order, in place of the errors that came before it was asked. */
function declineOrder(id: number, at: number, slot: 'cancel' | 'reorder', error: unknown) {
  if (selected !== id) return;
  settle(at, 'cancel', 'reorder');
  decline(slot, error);
}

async function cancel(id: number) {
  const at = clock++;
  cancelled.add(id);
  publish();
  try {
    await api.cancelOrder(id);
    settle(at, 'cancel', 'reorder');
  } catch (error) {
    cancelled.delete(id);
    declineOrder(id, at, 'cancel', error);
  }
  publish();
}

export function reorder(id: number, lines: Line[]): boolean {
  const at = clock;
  const ask = () => api.reorder(id);
  if (open()) {
    void change({ kind: 'reorder', lines }, ask, ['cancel', 'reorder'], e => declineOrder(id, at, 'reorder', e));
  }
  return true;
}
