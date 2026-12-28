// The shop's starting data, a model of the server's cart, and the steps the tests share.

// Products by aisle. `stock` is how many can be in a cart at most.
export const FRUIT = [
  { sku: "apple", name: "Apples", price: 50, stock: 6 },
  { sku: "banana", name: "Bananas", price: 30, stock: 2 },
];
export const BAKERY = [
  { sku: "bread", name: "Bread", price: 250, stock: 3 },
  { sku: "bun", name: "Buns", price: 120, stock: 4 },
];
export const DAIRY = [
  { sku: "milk", name: "Milk", price: 110, stock: 5 },
  { sku: "eggs", name: "Eggs", price: 320, stock: 1 },
];
export const PRODUCTS = [...FRUIT, ...BAKERY, ...DAIRY];
const bySku = Object.fromEntries(PRODUCTS.map(p => [p.sku, p]));

/** an amount in cents as the brief writes it: `$4.50` */
export const usd = c => `$${(c / 100).toFixed(2)}`;

// What the server works out: 10% off with SAVE10, $1 off with ONEOFF; delivery $3.00 under $20.00, free from there.
const PROMOS = { SAVE10: s => Math.round(s / 10), ONEOFF: s => Math.min(100, s) };
/** the server's whole cart for `qtys` ([[sku, qty], ...] in cart order) and `promo` */
export function cartOf(qtys, promo = null) {
  const lines = qtys.filter(([, q]) => q > 0).map(([sku, qty]) => ({ sku, name: bySku[sku].name, price: bySku[sku].price, qty }));
  const subtotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
  const discount = promo ? PROMOS[promo](subtotal) : 0;
  const delivery = subtotal === 0 || subtotal >= 2000 ? 0 : 300;
  return { lines, promo, subtotal, discount, delivery, total: subtotal - discount + delivery };
}
/** the cart when the app opens: two apples */
export const CART = cartOf([["apple", 2]]);
export const EMPTY = cartOf([]);

/** what `product` reads for a product, with the cart's quantity of it */
export const productRow = (p, qty = 0) => `${p.name} · ${usd(p.price)} · ${p.stock} left${qty ? ` · in cart: ${qty}` : ""}`;
/** what `line` reads for a cart line */
export const lineRow = l => `${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`;
export const lineRows = cart => cart.lines.map(lineRow);
export const count = cart => `cart (${cart.lines.reduce((s, l) => s + l.qty, 0)})`;

// Orders
export const ORDERS = [
  { id: 42, items: 3, total: 640, status: "placed" },
  { id: 41, items: 1, total: 550, status: "cancelled" },
];
export const orderRow = o => `#${o.id} · ${o.items} items · ${usd(o.total)} · ${o.status}`;
export const ORDER_ROWS = ORDERS.map(orderRow);
export const O42 = { id: 42, lines: [{ sku: "bread", name: "Bread", price: 250, qty: 1 }, { sku: "banana", name: "Bananas", price: 30, qty: 2 }] };
export const O41 = { id: 41, lines: [{ sku: "bread", name: "Bread", price: 250, qty: 1 }] };
export const orderLineRows = o => o.lines.map(l => `${l.name} × ${l.qty}`);

// Steps
/** the cart and the fruit aisle loaded (the app opens on the shop page) */
export async function opened(app, cart = CART, fruit = FRUIT) {
  await app.land("fetchCart:", cart);
  await app.land("fetchProducts:fruit", fruit);
}
/** click a button (`add`, `plus`, `minus`, `remove`) beside the product or line whose text starts with `name` */
export async function addOne(app, name) { await app.clickNear("product", name, "add"); }
export async function onLine(app, name, button) { await app.clickNear("line", name, button); }
/** open the cart page */
export async function cartPage(app) { await app.click("tab-cart"); }
/** type a code into promo-input and click apply */
export async function applyCode(app, code) { await app.type("promo-input", code); await app.click("apply"); }
/** open the orders page and land its list */
export async function ordersPage(app, list = ORDERS) { await app.click("tab-orders"); await app.land("fetchOrders:", list); }
/** select order `id` and land its lines */
export async function selectOrder(app, detail = O42) { await app.clickText("order", `#${detail.id} `); await app.land(`fetchOrder:${detail.id}`, detail); }
/** the four totals as the brief writes them, for a known cart */
export async function totals(app, cart) {
  await app.eq("subtotal", `subtotal ${usd(cart.subtotal)}`);
  if (cart.promo) await app.eq("discount", `discount -${usd(cart.discount)}`);
  else if (await app.exists("discount")) throw new Error("expected no [discount] with no promo applied");
  await app.eq("delivery", `delivery ${usd(cart.delivery)}`);
  await app.eq("total", `total ${usd(cart.total)}`);
}
/** every amount shown says `updating` (or there is none to show) */
export async function updating(app) {
  for (const id of ["subtotal", "discount", "delivery", "total"]) {
    if (id === "discount" && !(await app.exists(id))) continue;
    await app.see(id, "updating");
  }
}

// The server (2026-12-28). An app may ask the cart, a product list, the orders or an order again after any write,
// accepted or declined. The tests answer each such re-ask, asked while a write's answer lands, with what the server
// holds at that moment: the server takes a write when the test lands it, so a re-ask sees every write landed before it
// and none still in the air. A test's own answers stay in charge of everything else.
const FETCH = /^(fetchCart|fetchProducts|fetchOrders|fetchOrder):/;
const CART_WRITES = /^(setQuantity|applyPromo|removePromo|reorder):/;
function server(app) {
  const last = new Map();   // a fetch key's last answer, as the server holds it now
  const land = app.land.bind(app), fail = app.fail.bind(app);
  const s = Object.create(app);
  const reask = async before => {
    for (let i = 0; i < 3; i++) {
      const now = (await app.pending()).filter(k => FETCH.test(k) && !before.has(k) && last.has(k));
      if (!now.length) return;
      for (const k of now) await land(k, last.get(k));
    }
  };
  const after = (key, value) => {
    if (FETCH.test(key)) last.set(key, value);
    else if (CART_WRITES.test(key)) last.set("fetchCart:", value);
    else if (key.startsWith("placeOrder:")) {
      const cart = last.get("fetchCart:");
      last.set("fetchCart:", cartOf([]));
      const orders = last.get("fetchOrders:");
      if (orders && cart) last.set("fetchOrders:", [{ id: value.id, items: cart.lines.reduce((n, l) => n + l.qty, 0), total: value.total, status: "placed" }, ...orders]);
    } else if (key.startsWith("cancelOrder:")) {
      const orders = last.get("fetchOrders:");
      if (orders) last.set("fetchOrders:", orders.map(o => o.id === value.id ? { ...o, status: "cancelled" } : o));
    }
  };
  s.land = async (key, value) => {
    const before = new Set((await app.pending()).filter(k => FETCH.test(k)));
    await land(key, value);
    after(key, value);
    if (!FETCH.test(key)) await reask(before);
  };
  s.fail = async (key, message) => {
    const before = new Set((await app.pending()).filter(k => FETCH.test(k)));
    await fail(key, message);
    if (!FETCH.test(key)) await reask(before);
  };
  s.landOnly = async (fn, value) => s.land(await app.only(fn), value);
  s.failOnly = async (fn, message) => s.fail(await app.only(fn), message);
  /** what the server holds for a fetch key now */
  s.serverHas = key => last.get(key);
  return s;
}
/** the tests, run against a server that answers re-asks */
export const withServer = tests => tests.map(t => ({ ...t, run: app => t.run(server(app)) }));
