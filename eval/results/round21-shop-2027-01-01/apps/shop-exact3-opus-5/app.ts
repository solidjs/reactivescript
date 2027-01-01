import * as api from './src/api.js';
import type { Aisle, Cart, Line, Order, Product } from './src/api.js';

// The app's one store. `watch` streams a picture of it to Contract after every change, and each of the other exports
// is something the person did. The cart belongs to the app; the shop and orders pages start afresh when they open.

type Tab = "shop" | "cart" | "orders";
type Phase = "loading" | "ready" | "failed";
type Loaded<T> = { phase: Phase; message: string; value: T };

// A change the server has not answered yet. The cart on screen is the server's last answer with these replayed on top.
type Change =
  | { kind: "quantity"; sku: string; name: string; price: number; qty: number }
  | { kind: "apply"; code: string }
  | { kind: "remove-promo" }
  | { kind: "reorder"; lines: Line[] };

type ShownCart = { lines: Line[]; promo: string | null; applying: string | null };

type View = {
  tab: string;
  aisle: string;
  products: { phase: string; message: string; rows: { sku: string; name: string; price: number; stock: number; inCart: number }[] };
  cart: {
    phase: string;
    message: string;
    count: number;
    lines: { sku: string; name: string; qty: number; amount: number }[];
    promo: string | null;
    applying: string | null;
    discounted: boolean;
    updating: boolean;
    subtotal: number;
    discount: number;
    delivery: number;
    total: number;
  };
  canChange: boolean;
  canOrder: boolean;
  changeError: string | null;
  promoError: string | null;
  placing: boolean;
  placed: { id: number; total: number } | null;
  orderError: string | null;
  orders: { phase: string; message: string; rows: { id: number; items: number; total: number; status: string }[] };
  selected: {
    id: number;
    status: string;
    phase: string;
    message: string;
    lines: { sku: string; name: string; qty: number }[];
    cancelError: string | null;
    reorderError: string | null;
  } | null;
};

const EMPTY: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };
const RETRY_AMOUNTS_MS = 5000;

const loading = <T>(value: T): Loaded<T> => ({ phase: "loading", message: "", value });
const ready = <T>(value: T): Loaded<T> => ({ phase: "ready", message: "", value });
const failed = <T>(value: T, error: unknown): Loaded<T> => ({ phase: "failed", message: messageOf(error), value });
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

let started = false;
let tab: Tab = "shop";

let cart: Loaded<Cart> = loading(EMPTY);
let changes: Change[] = [];
let amountsKnown = true; // false from an accepted order until the server says what its emptied cart amounts to
let changeError: string | null = null;
let promoError: string | null = null;
let placing = false;
let placed: { id: number; total: number } | null = null;
let orderError: string | null = null;

let aisle: Aisle = "fruit";
let products: Loaded<Product[]> = loading([]);

let orders: Loaded<Order[]> = loading([]);
let selectedId: number | null = null;
let detail: Loaded<Line[]> = loading([]);
let cancelError: string | null = null;
let reorderError: string | null = null;
// Orders whose cancel is in the air or accepted. A list asked before the cancel landed still says `placed`.
const cancelled = new Set<number>();

// Only the newest request of each kind may answer.
let productsAsk = 0;
let ordersAsk = 0;
let detailAsk = 0;
let amountsAsk = 0;

// ---- The cart as shown

function withQuantity(lines: Line[], line: Line): Line[] {
  if (line.qty <= 0) return lines.filter(l => l.sku !== line.sku);
  if (lines.some(l => l.sku === line.sku)) return lines.map(l => (l.sku === line.sku ? { ...l, qty: line.qty } : l));
  return [...lines, line];
}

function shownCart(): ShownCart {
  let { lines, promo } = cart.value;
  let applying: string | null = null;
  for (const change of changes) {
    if (change.kind === "quantity") {
      const { sku, name, price, qty } = change;
      lines = withQuantity(lines, { sku, name, price, qty });
    } else if (change.kind === "reorder") {
      for (const { sku, name, price, qty } of change.lines) {
        lines = withQuantity(lines, { sku, name, price, qty: qtyOf(lines, sku) + qty });
      }
    } else if (change.kind === "apply") {
      applying = change.code;
    } else {
      promo = null;
      applying = null;
    }
  }
  return { lines, promo, applying };
}

const qtyOf = (lines: Line[], sku: string): number => lines.find(l => l.sku === sku)?.qty ?? 0;
const canChange = (): boolean => cart.phase === "ready" && !placing;
const settled = (): boolean => changes.length === 0 && amountsKnown;
const canOrder = (): boolean => canChange() && settled() && cart.value.lines.length > 0;
const statusOf = (order: Order): string => (cancelled.has(order.id) ? "cancelled" : order.status);

function view(): View {
  const shown = shownCart();
  const { subtotal, discount, delivery, total } = cart.value;
  const order = orders.value.find(o => o.id === selectedId);
  return {
    tab,
    aisle,
    products: {
      phase: products.phase,
      message: products.message,
      rows: products.value.map(({ sku, name, price, stock }) => ({ sku, name, price, stock, inCart: qtyOf(shown.lines, sku) })),
    },
    cart: {
      phase: cart.phase,
      message: cart.message,
      count: shown.lines.reduce((n, l) => n + l.qty, 0),
      lines: shown.lines.map(({ sku, name, price, qty }) => ({ sku, name, qty, amount: price * qty })),
      promo: shown.promo,
      applying: shown.applying,
      discounted: shown.promo !== null,
      updating: !settled(),
      subtotal,
      discount,
      delivery,
      total,
    },
    canChange: canChange(),
    canOrder: canOrder(),
    changeError,
    promoError,
    placing,
    placed,
    orderError,
    orders: {
      phase: orders.phase,
      message: orders.message,
      rows: orders.value.map(o => ({ id: o.id, items: o.items, total: o.total, status: statusOf(o) })),
    },
    selected: order
      ? {
          id: order.id,
          status: statusOf(order),
          phase: detail.phase,
          message: detail.message,
          lines: detail.value.map(({ sku, name, qty }) => ({ sku, name, qty })),
          cancelError,
          reorderError,
        }
      : null,
  };
}

// ---- Streaming it to the page

const waiting = new Set<() => void>();
let version = 0;

function publish(): void {
  version++;
  for (const wake of [...waiting]) wake();
  waiting.clear();
}

// Each reader gets the newest picture; the ones it was too slow for are skipped.
export async function* watch(): AsyncGenerator<View> {
  if (!started) {
    started = true;
    void loadCart();
    void loadProducts();
  }
  for (;;) {
    const seen = version;
    yield view();
    if (seen === version) await new Promise<void>(wake => waiting.add(wake));
  }
}

// ---- Loading

async function loadCart(): Promise<void> {
  cart = loading(EMPTY);
  publish();
  try {
    cart = ready(await api.fetchCart());
  } catch (error) {
    cart = failed(EMPTY, error);
  }
  publish();
}

async function loadProducts(): Promise<void> {
  const ask = ++productsAsk;
  products = loading([]);
  publish();
  let answer: Loaded<Product[]>;
  try {
    answer = ready(await api.fetchProducts(aisle));
  } catch (error) {
    answer = failed([], error);
  }
  if (ask !== productsAsk) return;
  products = answer;
  publish();
}

// With a list on screen this asks again quietly, and a failure keeps that list.
async function loadOrders(): Promise<void> {
  const ask = ++ordersAsk;
  let answer: Loaded<Order[]>;
  try {
    answer = ready(await api.fetchOrders());
  } catch (error) {
    answer = failed([], error);
  }
  if (ask !== ordersAsk || (answer.phase === "failed" && orders.phase === "ready")) return;
  orders = answer;
  publish();
}

async function loadDetail(id: number): Promise<void> {
  const ask = ++detailAsk;
  detail = loading([]);
  publish();
  let answer: Loaded<Line[]>;
  try {
    answer = ready((await api.fetchOrder(id)).lines);
  } catch (error) {
    answer = failed([], error);
  }
  if (ask !== detailAsk) return;
  detail = answer;
  publish();
}

// An accepted order answers no cart, so the emptied cart's amounts are asked for. Any change made meanwhile answers
// a newer cart, which makes this answer void.
async function loadAmounts(): Promise<void> {
  const ask = ++amountsAsk;
  try {
    const answer = await api.fetchCart();
    if (ask !== amountsAsk) return;
    cart = ready(answer);
    amountsKnown = true;
    publish();
  } catch {
    setTimeout(() => {
      if (ask === amountsAsk) void loadAmounts();
    }, RETRY_AMOUNTS_MS);
  }
}

// ---- Changing the cart

// Shows `change` until the server answers it. Answers arrive in the order the server handled the changes, so each
// accepted one is the newest cart, and the changes still waiting are replayed on it. Resolves to the error, if declined.
async function change(made: Change, ask: () => Promise<Cart>, declined: (message: string) => void): Promise<boolean> {
  amountsAsk++;
  changes = [...changes, made];
  publish();
  let accepted = false;
  try {
    const answer = await ask();
    cart = ready(answer);
    amountsKnown = true;
    accepted = true;
  } catch (error) {
    declined(messageOf(error));
  }
  changes = changes.filter(c => c !== made);
  if (!amountsKnown && changes.length === 0) void loadAmounts();
  publish();
  return accepted;
}

function setQuantity(line: Omit<Line, "qty">, qty: number): void {
  const { sku, name, price } = line;
  changeError = null;
  void change({ kind: "quantity", sku, name, price, qty }, () => api.setQuantity(sku, qty), message => {
    changeError = message;
  });
}

// ---- What the person does. Each checks again what its button's `disabled` says, for a press that beat the redraw.

export function openTab(next: string): boolean {
  if (next === tab || (next !== "shop" && next !== "cart" && next !== "orders")) return false;
  tab = next;
  // Leaving discards the shop and orders pages, with what they still wait for.
  productsAsk++;
  ordersAsk++;
  detailAsk++;
  aisle = "fruit";
  products = loading([]);
  orders = loading([]);
  selectedId = null;
  detail = loading([]);
  cancelError = null;
  reorderError = null;
  publish();
  if (tab === "shop") void loadProducts();
  if (tab === "orders") void loadOrders();
  return true;
}

export function openAisle(next: string): boolean {
  if (next === aisle || (next !== "fruit" && next !== "bakery" && next !== "dairy")) return false;
  aisle = next;
  void loadProducts();
  return true;
}

export function retryProducts(): boolean {
  if (products.phase !== "failed") return false;
  void loadProducts();
  return true;
}

export function retryCart(): boolean {
  if (cart.phase !== "failed") return false;
  void loadCart();
  return true;
}

export function addProduct(sku: string): boolean {
  const product = products.value.find(p => p.sku === sku);
  if (!product || !canChange()) return false;
  const qty = qtyOf(shownCart().lines, sku);
  if (qty >= product.stock) return false;
  setQuantity(product, qty + 1);
  return true;
}

export function stepLine(sku: string, by: number): boolean {
  const line = shownCart().lines.find(l => l.sku === sku);
  if (!line || !canChange()) return false;
  setQuantity(line, line.qty + by);
  return true;
}

export function removeLine(sku: string): boolean {
  const line = shownCart().lines.find(l => l.sku === sku);
  if (!line || !canChange()) return false;
  setQuantity(line, 0);
  return true;
}

// Answers the code once the server has accepted it, for the input to let go of it, and "" otherwise.
export async function usePromo(code: string): Promise<string> {
  if (code === "" || !canChange()) return "";
  promoError = null;
  const accepted = await change({ kind: "apply", code }, () => api.applyPromo(code), message => {
    promoError = message;
  });
  return accepted ? code : "";
}

export function dropPromo(): boolean {
  const { promo, applying } = shownCart();
  if (promo === null || applying !== null || !canChange()) return false;
  promoError = null;
  void change({ kind: "remove-promo" }, () => api.removePromo(), message => {
    promoError = message;
  });
  return true;
}

export async function orderCart(): Promise<boolean> {
  if (!canOrder()) return false;
  placing = true;
  placed = null;
  orderError = null;
  publish();
  try {
    const { id, total } = await api.placeOrder();
    placed = { id, total };
    cart = ready(EMPTY);
    amountsKnown = false;
    void loadAmounts();
    if (tab === "orders") void loadOrders();
  } catch (error) {
    orderError = messageOf(error);
  }
  placing = false;
  publish();
  return true;
}

export function selectOrder(id: number): boolean {
  // Pressing the selected order again asks again only for lines that failed to load.
  if (id === selectedId && detail.phase !== "failed") return false;
  if (id !== selectedId) {
    selectedId = id;
    cancelError = null;
    reorderError = null;
  }
  void loadDetail(id);
  return true;
}

export async function cancelSelected(): Promise<boolean> {
  const order = orders.value.find(o => o.id === selectedId);
  if (!order || statusOf(order) !== "placed") return false;
  cancelError = null;
  reorderError = null;
  cancelled.add(order.id);
  publish();
  try {
    await api.cancelOrder(order.id);
  } catch (error) {
    cancelled.delete(order.id);
    if (selectedId === order.id) cancelError = messageOf(error);
  }
  publish();
  return true;
}

export function reorderSelected(): boolean {
  const id = selectedId;
  if (id === null || detail.phase !== "ready" || !canChange()) return false;
  cancelError = null;
  reorderError = null;
  void change({ kind: "reorder", lines: detail.value }, () => api.reorder(id), message => {
    if (selectedId === id) reorderError = message;
  });
  return true;
}
