import * as api from './src/api.js';

// The shop's state lives here, for the life of the page. `watch` streams it to the interface as one record, so the
// badge, the product counts and the cart page can never disagree; every other export is something a person does.
//
// The cart as shown is the server's last cart with the changes still waiting for the server replayed on top, in the
// order they were made. Accepted, a change gives way to the server's answer; declined, it is just dropped.

type ItemLine = { sku: string; name: string; price: number; qty: number };
type ShopProduct = { sku: string; name: string; price: number; stock: number; inCart: number };
type ShopOrder = { id: number; items: number; total: number; status: string };
type Phase = "loading" | "failed" | "ready";
type Detail = { id: number; status: string; phase: string; error: string; lines: ItemLine[] };
type Shop = {
  page: string;
  cartPhase: string; cartError: string; locked: boolean;
  lines: ItemLine[]; count: number;
  updating: boolean; hasPromo: boolean; subtotal: number; discount: number; delivery: number; total: number;
  promo: string | null; applying: string | null;
  canOrder: boolean; placing: boolean; placed: { id: number; total: number } | null;
  changeError: string | null; promoError: string | null; orderError: string | null;
  cancelError: string | null; reorderError: string | null;
  aisle: string; productsPhase: string; productsError: string; products: ShopProduct[];
  ordersPhase: string; ordersError: string; orders: ShopOrder[]; detail: Detail | null;
};

type Loaded<T> = { phase: Phase; error: string; data: T; ask: number };
const unloaded = <T>(data: T): Loaded<T> => ({ phase: "loading", error: "", data, ask: 0 });
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

const EMPTY_CART: api.Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

// --- State

let page = "shop";
const cart = unloaded(EMPTY_CART);
let amountsKnown = true; // false from an accepted order until the server tells its cart again
let placing = false;
let placed: { id: number; total: number } | null = null;

let aisle: api.Aisle = "fruit";
let products = unloaded<api.Product[]>([]);
let orders = unloaded<api.Order[]>([]);
let selected: number | null = null;
let detail = unloaded<ItemLine[]>([]);

// Cancels outlive the orders page: a list asked before the server took one may still say `placed`.
const cancelling = new Set<number>();
const cancelled = new Set<number>();

type CartChange =
  | { kind: "set"; line: ItemLine }
  | { kind: "apply"; code: string }
  | { kind: "remove" }
  | { kind: "reorder"; lines: ItemLine[] };
let changes: CartChange[] = [];

// --- Errors

// An error goes once a change of its group that was made after it is accepted. `clock` orders the two.
type Slot = "change" | "promo" | "order" | "cancel" | "reorder";
const errors = new Map<Slot, { message: string; at: number }>();
let clock = 0;
const now = () => ++clock;
const errorText = (slot: Slot) => errors.get(slot)?.message ?? null;
const clearOlder = (group: Slot[], madeAt: number) => {
  for (const slot of group) if ((errors.get(slot)?.at ?? Infinity) < madeAt) errors.delete(slot);
};
const showError = (slot: Slot, e: unknown) => { errors.set(slot, { message: messageOf(e), at: now() }); };
const ORDER_ACTIONS: Slot[] = ["cancel", "reorder"];

// --- What is shown

function addTo(lines: ItemLine[], line: ItemLine, qty: number): ItemLine[] {
  if (qty <= 0) return lines.filter(l => l.sku !== line.sku);
  if (lines.some(l => l.sku === line.sku)) return lines.map(l => (l.sku === line.sku ? { ...l, qty } : l));
  return [...lines, { ...line, qty }];
}
const qtyOf = (lines: ItemLine[], sku: string) => lines.find(l => l.sku === sku)?.qty ?? 0;

function shownCart() {
  let { lines, promo } = cart.data;
  let applying: string | null = null;
  for (const c of changes) {
    if (c.kind === "set") lines = addTo(lines, c.line, c.line.qty);
    else if (c.kind === "reorder") for (const l of c.lines) lines = addTo(lines, l, qtyOf(lines, l.sku) + l.qty);
    else if (c.kind === "apply") applying = c.code;
    else { promo = null; applying = null; }
  }
  return { lines, promo, applying };
}

const locked = () => cart.phase !== "ready" || placing;
const updating = () => changes.length > 0 || !amountsKnown;
const canOrder = () => !locked() && !updating() && cart.data.lines.length > 0;
const shownStatus = (o: api.Order) => (cancelling.has(o.id) || cancelled.has(o.id) ? "cancelled" : o.status);
const selectedOrder = () => orders.data.find(o => o.id === selected);

function snapshot(): Shop {
  const { lines, promo, applying } = shownCart();
  const { subtotal, discount, delivery, total } = cart.data;
  const order = selectedOrder();
  return {
    page,
    cartPhase: cart.phase, cartError: cart.error, locked: locked(),
    lines: lines.map(({ sku, name, price, qty }) => ({ sku, name, price, qty })),
    count: lines.reduce((n, l) => n + l.qty, 0),
    updating: updating(), hasPromo: promo !== null, subtotal, discount, delivery, total,
    promo, applying,
    canOrder: canOrder(), placing, placed,
    changeError: errorText("change"), promoError: errorText("promo"), orderError: errorText("order"),
    cancelError: errorText("cancel"), reorderError: errorText("reorder"),
    aisle, productsPhase: products.phase, productsError: products.error,
    products: products.data.map(({ sku, name, price, stock }) => ({ sku, name, price, stock, inCart: qtyOf(lines, sku) })),
    ordersPhase: orders.phase, ordersError: orders.error,
    orders: orders.data.map(o => ({ id: o.id, items: o.items, total: o.total, status: shownStatus(o) })),
    detail: order
      ? { id: order.id, status: shownStatus(order), phase: detail.phase, error: detail.error, lines: detail.data }
      : null,
  };
}

// Each watcher is woken to read the newest snapshot; the ones it was too slow for are skipped.
const watchers = new Set<() => void>();
function changed(): boolean {
  for (const wake of watchers) wake();
  return true;
}

// --- Loading

/** Ask for `slot`'s data; only the answer to its latest ask counts. */
function load<T>(slot: Loaded<T>, blank: T, ask: () => Promise<T>) {
  const mine = ++slot.ask;
  slot.phase = "loading";
  slot.error = "";
  slot.data = blank;
  ask().then(
    data => { if (mine === slot.ask) { slot.phase = "ready"; slot.data = data; changed(); } },
    e => { if (mine === slot.ask) { slot.phase = "failed"; slot.error = messageOf(e); changed(); } },
  );
}
const loadCart = () => load(cart, EMPTY_CART, api.fetchCart);
function loadProducts() {
  const wanted = aisle;
  load(products, [], () => api.fetchProducts(wanted));
}
const loadDetail = (id: number) => load(detail, [], async () =>
  (await api.fetchOrder(id)).lines.map(({ sku, name, price, qty }) => ({ sku, name, price, qty })));

/** After an order, ask what the server's amounts are for the cart it emptied. A cart change's answer also tells. */
let refreshes = 0;
function refreshCart() {
  const mine = ++refreshes;
  const wanted = () => mine === refreshes && !amountsKnown && changes.length === 0;
  api.fetchCart().then(
    data => { if (wanted()) { cart.data = data; amountsKnown = true; changed(); } },
    () => { setTimeout(() => { if (wanted()) refreshCart(); }, 3000); },
  );
}

let started = false;
export function watch(): AsyncIterator<Shop> {
  if (!started) {
    started = true;
    loadCart();
    loadProducts();
  }
  let fresh = true;
  let closed = false;
  let waiting: (() => void) | undefined;
  const wake = () => { fresh = true; waiting?.(); };
  watchers.add(wake);
  return {
    async next() {
      while (!fresh && !closed) await new Promise<void>(resolve => { waiting = resolve; });
      waiting = undefined;
      if (closed) return { done: true, value: undefined };
      fresh = false;
      return { done: false, value: snapshot() };
    },
    async return() {
      closed = true;
      watchers.delete(wake);
      waiting?.();
      return { done: true, value: undefined };
    },
  };
}

// --- Pages

export function openPage(next: string): boolean {
  if (next === page) return true;
  page = next;
  // Leaving a page discards it, and an answer still on its way to it.
  products.ask++;
  orders.ask++;
  detail.ask++;
  products = unloaded<api.Product[]>([]);
  orders = unloaded<api.Order[]>([]);
  detail = unloaded<ItemLine[]>([]);
  aisle = "fruit";
  selected = null;
  for (const slot of ORDER_ACTIONS) errors.delete(slot);
  if (page === "shop") loadProducts();
  if (page === "orders") load(orders, [], api.fetchOrders);
  return changed();
}

export function chooseAisle(next: string): boolean {
  if (next === aisle) return true;
  aisle = next as api.Aisle;
  loadProducts();
  return changed();
}

export function retryProducts(): boolean {
  if (products.phase === "failed") loadProducts();
  return changed();
}

export function retryCart(): boolean {
  if (cart.phase === "failed") loadCart();
  return changed();
}

// --- Changing the cart

/** Show `change` now and send it. Answers whether the server accepted it. */
async function changeCart(change: CartChange, slot: Slot, group: Slot[], send: () => Promise<api.Cart>, about?: number) {
  const madeAt = now();
  changes = [...changes, change];
  const answer = send();
  changed();
  let accepted = true;
  try {
    // Answers come in the order the server handled the changes, so the latest is its cart.
    cart.data = await answer;
    amountsKnown = true;
    clearOlder(group, madeAt);
  } catch (e) {
    accepted = false;
    clearOlder(group, madeAt);
    if (about === undefined || about === selected) showError(slot, e);
  }
  changes = changes.filter(c => c !== change);
  if (!amountsKnown && changes.length === 0) refreshCart();
  changed();
  return accepted;
}

function setQuantity(line: ItemLine, qty: number) {
  void changeCart({ kind: "set", line: { ...line, qty } }, "change", ["change"], () => api.setQuantity(line.sku, qty));
}

// These read the cart as it is now, not as the button last saw it, so quick clicks each count.
export function addProduct(sku: string): boolean {
  const product = products.data.find(p => p.sku === sku);
  const qty = qtyOf(shownCart().lines, sku);
  if (!product || locked() || qty >= product.stock) return false;
  setQuantity({ sku, name: product.name, price: product.price, qty }, qty + 1);
  return true;
}

export function stepLine(sku: string, by: number): boolean {
  const line = shownCart().lines.find(l => l.sku === sku);
  if (!line || locked()) return false;
  setQuantity(line, line.qty + by);
  return true;
}

export function removeLine(sku: string): boolean {
  const line = shownCart().lines.find(l => l.sku === sku);
  if (!line || locked()) return false;
  setQuantity(line, 0);
  return true;
}

/** Answers the code once the server has accepted it, and "" if it did not. */
export async function applyCode(typed: string): Promise<string> {
  const code = typed.trim();
  if (code === "" || locked() || shownCart().applying === code) return "";
  const accepted = await changeCart({ kind: "apply", code }, "promo", ["promo"], () => api.applyPromo(code));
  return accepted ? code : "";
}

export function dropPromo(): boolean {
  const { promo, applying } = shownCart();
  if (locked() || promo === null || applying !== null) return false;
  void changeCart({ kind: "remove" }, "promo", ["promo"], api.removePromo);
  return true;
}

export function placeOrder(): boolean {
  if (!canOrder()) return false;
  const madeAt = now();
  placing = true;
  placed = null;
  api.placeOrder().then(
    ({ id, total }) => {
      placing = false;
      placed = { id, total };
      clearOlder(["order"], madeAt);
      cart.data = EMPTY_CART;
      amountsKnown = false;
      refreshCart();
      changed();
    },
    e => {
      placing = false;
      clearOlder(["order"], madeAt);
      showError("order", e);
      changed();
    },
  );
  return changed();
}

// --- Orders

export function selectOrder(id: number): boolean {
  if (id === selected && detail.phase !== "failed") return true;
  if (id !== selected) for (const slot of ORDER_ACTIONS) errors.delete(slot);
  selected = id;
  loadDetail(id);
  return changed();
}

export function cancelSelected(): boolean {
  const order = selectedOrder();
  if (!order || shownStatus(order) !== "placed") return false;
  const { id } = order;
  const madeAt = now();
  cancelling.add(id);
  api.cancelOrder(id).then(
    () => {
      cancelling.delete(id);
      cancelled.add(id);
      clearOlder(ORDER_ACTIONS, madeAt);
      changed();
    },
    e => {
      cancelling.delete(id);
      clearOlder(ORDER_ACTIONS, madeAt);
      if (selected === id) showError("cancel", e);
      changed();
    },
  );
  return changed();
}

export function reorderSelected(): boolean {
  if (selected === null || detail.phase !== "ready" || locked()) return false;
  const id = selected;
  void changeCart({ kind: "reorder", lines: detail.data }, "reorder", ORDER_ACTIONS, () => api.reorder(id), id);
  return true;
}
