import {
  applyPromo,
  cancelOrder,
  fetchCart,
  fetchOrder,
  fetchOrders,
  fetchProducts,
  placeOrder,
  removePromo,
  reorder,
  setQuantity,
} from "./api.js";
import type { Aisle, Cart, Line, Order, Product } from "./api.js";

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];
const EMPTY_CART: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

// An error, with the sequence number at which it was set: a later change sent after it and accepted clears it.
type Err = { msg: string; seq: number };
type ActionErr = { orderId: number; msg: string; seq: number };

// A cart write that the server has not answered yet. The cart on screen is the server's last answer with these applied.
type Op =
  | { id: number; seq: number; kind: "qty"; sku: string; name: string; price: number; qty: number }
  | { id: number; seq: number; kind: "promo"; code: string | null }
  | { id: number; seq: number; kind: "reorder"; lines: Line[] };

type Ask<T> = { s: "loading" } | { s: "ready"; v: T } | { s: "error"; msg: string };
type Page = "shop" | "cart" | "orders";
type ShopState = { aisle: Aisle; products: Ask<Product[]>; token: number };
type OrdersState = {
  list: Ask<Order[]>;
  token: number;
  selected: number | null;
  detail: Ask<Line[]>;
  detailToken: number;
};
type View = { lines: Line[]; pending: boolean; promo: string | null; promoText: string };

let root: HTMLElement;
let promoInput: HTMLInputElement;
let page: Page = "shop";
let shop: ShopState | null = null;
let orders: OrdersState | null = null;
let seq = 0;
let opSeq = 0;
let cancelErr: ActionErr | null = null;
let reorderErr: ActionErr | null = null;

// The cart belongs to the whole app: it survives page changes.
const cart: {
  status: "loading" | "ready" | "error";
  server: Cart | null;
  loadError: string;
  ops: Op[];
  change: Err | null;
  promo: Err | null;
  placing: boolean;
  orderStatus: string | null;
  order: Err | null;
} = {
  status: "loading",
  server: null,
  loadError: "",
  ops: [],
  change: null,
  promo: null,
  placing: false,
  orderStatus: null,
  order: null,
};

const usd = (c: number): string => `$${(c / 100).toFixed(2)}`;
const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function el(tag: string, attrs: Record<string, string>, ...kids: Array<Node | string | false | null | undefined>): HTMLElement {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const k of kids) if (k) e.append(k);
  return e;
}

function button(label: string, testid: string, onClick: () => void, disabled = false): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = label;
  b.setAttribute("data-testid", testid);
  b.disabled = disabled;
  b.addEventListener("click", () => {
    if (!b.disabled) onClick();
  });
  return b;
}

function canChange(): boolean {
  return cart.status === "ready" && !cart.placing;
}

function setLine(lines: Line[], sku: string, name: string, price: number, qty: number): Line[] {
  const i = lines.findIndex(l => l.sku === sku);
  if (qty <= 0) return i < 0 ? lines : lines.filter((_, j) => j !== i);
  if (i < 0) return [...lines, { sku, name, price, qty }];
  return lines.map((l, j) => (j === i ? { ...l, qty } : l));
}

// The cart as shown: the server's last answer with the writes still in the air applied in order.
function view(): View | null {
  if (cart.status !== "ready" || cart.server === null) return null;
  let lines: Line[] = cart.server.lines.map(l => ({ ...l }));
  let promoOp: Op | undefined;
  for (const op of cart.ops) {
    if (op.kind === "qty") lines = setLine(lines, op.sku, op.name, op.price, op.qty);
    else if (op.kind === "reorder")
      for (const l of op.lines) lines = setLine(lines, l.sku, l.name, l.price, (lines.find(x => x.sku === l.sku)?.qty ?? 0) + l.qty);
    else promoOp = op;
  }
  const serverPromo = cart.server.promo;
  let promo = serverPromo;
  let promoText = serverPromo ? `promo ${serverPromo}` : "no promo";
  if (promoOp && promoOp.kind === "promo") {
    promo = null;
    promoText = promoOp.code === null ? "no promo" : `applying ${promoOp.code}…`;
  }
  return { lines, pending: cart.ops.length > 0, promo, promoText };
}

function drop(id: number): void {
  cart.ops = cart.ops.filter(o => o.id !== id);
}

function loadCart(): void {
  cart.status = "loading";
  render();
  fetchCart().then(
    c => {
      cart.server = c;
      cart.status = "ready";
      render();
    },
    e => {
      cart.status = "error";
      cart.loadError = errorMessage(e);
      render();
    },
  );
}

function changeQty(sku: string, name: string, price: number, qty: number): void {
  if (!canChange()) return;
  const op: Op = { id: ++opSeq, seq: ++seq, kind: "qty", sku, name, price, qty };
  cart.ops.push(op);
  render();
  setQuantity(sku, qty).then(
    c => {
      cart.server = c;
      drop(op.id);
      if (cart.change && op.seq > cart.change.seq) cart.change = null;
      render();
    },
    e => {
      drop(op.id);
      cart.change = { msg: errorMessage(e), seq: ++seq };
      render();
    },
  );
}

function applyCode(): void {
  const code = promoInput.value.trim();
  if (!code || !canChange()) return;
  const op: Op = { id: ++opSeq, seq: ++seq, kind: "promo", code };
  cart.ops.push(op);
  render();
  applyPromo(code).then(
    c => {
      cart.server = c;
      drop(op.id);
      if (cart.promo && op.seq > cart.promo.seq) cart.promo = null;
      if (promoInput.value.trim() === code) promoInput.value = "";
      render();
    },
    e => {
      drop(op.id);
      cart.promo = { msg: errorMessage(e), seq: ++seq };
      render();
    },
  );
}

function removePromoNow(): void {
  if (!canChange()) return;
  const op: Op = { id: ++opSeq, seq: ++seq, kind: "promo", code: null };
  cart.ops.push(op);
  render();
  removePromo().then(
    c => {
      cart.server = c;
      drop(op.id);
      if (cart.promo && op.seq > cart.promo.seq) cart.promo = null;
      render();
    },
    e => {
      drop(op.id);
      cart.promo = { msg: errorMessage(e), seq: ++seq };
      render();
    },
  );
}

function placeNow(): void {
  const v = view();
  if (!v || !canChange() || v.lines.length === 0 || v.pending) return;
  cart.placing = true;
  cart.orderStatus = "placing order…";
  render();
  placeOrder().then(
    r => {
      cart.placing = false;
      cart.server = { ...EMPTY_CART };
      cart.orderStatus = `order #${r.id} placed · ${usd(r.total)}`;
      cart.order = null;
      render();
    },
    e => {
      cart.placing = false;
      cart.orderStatus = null;
      cart.order = { msg: errorMessage(e), seq: ++seq };
      render();
    },
  );
}

function loadProducts(s: ShopState): void {
  const token = ++s.token;
  const aisle = s.aisle;
  s.products = { s: "loading" };
  render();
  fetchProducts(aisle).then(
    list => {
      if (shop !== s || s.token !== token) return;
      s.products = { s: "ready", v: list };
      render();
    },
    e => {
      if (shop !== s || s.token !== token) return;
      s.products = { s: "error", msg: errorMessage(e) };
      render();
    },
  );
}

function chooseAisle(s: ShopState, a: Aisle): void {
  if (s.aisle === a) return;
  s.aisle = a;
  loadProducts(s);
}

function loadOrders(o: OrdersState): void {
  const token = ++o.token;
  o.list = { s: "loading" };
  render();
  fetchOrders().then(
    list => {
      if (orders !== o || o.token !== token) return;
      o.list = { s: "ready", v: list };
      render();
    },
    e => {
      if (orders !== o || o.token !== token) return;
      o.list = { s: "error", msg: errorMessage(e) };
      render();
    },
  );
}

function setRowStatus(o: OrdersState, id: number, status: Order["status"]): void {
  if (o.list.s !== "ready") return;
  const rows = o.list.v.map(r => (r.id === id ? { ...r, status } : r));
  o.list = { s: "ready", v: rows };
}

function selectOrder(o: OrdersState, id: number): void {
  if (o.selected !== id) {
    cancelErr = null;
    reorderErr = null;
  }
  const token = ++o.detailToken;
  o.selected = id;
  o.detail = { s: "loading" };
  render();
  fetchOrder(id).then(
    r => {
      if (orders !== o || o.detailToken !== token) return;
      o.detail = { s: "ready", v: r.lines };
      render();
    },
    e => {
      if (orders !== o || o.detailToken !== token) return;
      o.detail = { s: "error", msg: errorMessage(e) };
      render();
    },
  );
}

function cancelNow(o: OrdersState, id: number): void {
  setRowStatus(o, id, "cancelled");
  render();
  const mine = ++seq;
  cancelOrder(id).then(
    () => {
      if (cancelErr && cancelErr.orderId === id && mine > cancelErr.seq) cancelErr = null;
      render();
    },
    e => {
      if (orders === o) setRowStatus(o, id, "placed");
      cancelErr = { orderId: id, msg: errorMessage(e), seq: ++seq };
      render();
    },
  );
}

function reorderNow(id: number, lines: Line[]): void {
  if (!canChange()) return;
  const op: Op = { id: ++opSeq, seq: ++seq, kind: "reorder", lines };
  cart.ops.push(op);
  render();
  reorder(id).then(
    c => {
      cart.server = c;
      drop(op.id);
      if (reorderErr && op.seq > reorderErr.seq) reorderErr = null;
      render();
    },
    e => {
      drop(op.id);
      reorderErr = { orderId: id, msg: errorMessage(e), seq: ++seq };
      render();
    },
  );
}

function go(p: Page): void {
  if (p === page) return;
  // leaving the shop or orders page discards it; the cart page keeps its state
  shop = null;
  orders = null;
  cancelErr = null;
  reorderErr = null;
  page = p;
  if (p === "shop") {
    shop = { aisle: "fruit", products: { s: "loading" }, token: 0 };
    loadProducts(shop);
  } else if (p === "orders") {
    orders = { list: { s: "loading" }, token: 0, selected: null, detail: { s: "loading" }, detailToken: 0 };
    loadOrders(orders);
  } else render();
}

function headerView(v: View | null): HTMLElement {
  const tabs = (["shop", "cart", "orders"] as Page[]).map(p => {
    const b = button(p, `tab-${p}`, () => go(p));
    b.setAttribute("aria-pressed", String(page === p));
    return b;
  });
  const n = v ? v.lines.reduce((s, l) => s + l.qty, 0) : null;
  return el(
    "header",
    {},
    el("nav", {}, ...tabs),
    el("span", { "data-testid": "cart-count" }, n === null ? "cart" : `cart (${n})`),
  );
}

function shopView(v: View | null): HTMLElement {
  if (!shop) return el("section", {});
  const s = shop;
  const aisles = AISLES.map(a => {
    const b = button(a, `aisle-${a}`, () => chooseAisle(s, a));
    b.setAttribute("aria-pressed", String(s.aisle === a));
    return b;
  });
  const box = el("div", { "data-testid": "products" });
  const p = s.products;
  if (p.s === "loading") box.append(el("p", {}, "loading"));
  else if (p.s === "error") box.append(el("p", {}, `error: ${p.msg}`), button("retry", "retry", () => loadProducts(s)));
  else {
    box.append(
      el(
        "ul",
        {},
        ...p.v.map(prod => {
          const qty = v?.lines.find(l => l.sku === prod.sku)?.qty ?? 0;
          const label = `${prod.name} · ${usd(prod.price)} · ${prod.stock} left${qty > 0 ? ` · in cart: ${qty}` : ""}`;
          const full = qty >= prod.stock;
          return el(
            "li",
            {},
            el("span", { "data-testid": "product" }, label),
            " ",
            button("add", "add", () => changeQty(prod.sku, prod.name, prod.price, qty + 1), !v || cart.placing || full),
          );
        }),
      ),
    );
  }
  return el("section", {}, el("nav", {}, ...aisles), box);
}

function cartView(v: View | null): HTMLElement {
  if (cart.status === "loading") return el("section", {}, el("p", {}, "loading cart"));
  if (cart.status === "error" || !v || cart.server === null) {
    return el(
      "section",
      {},
      el("p", {}, `cart error: ${cart.loadError}`),
      button("retry", "retry-cart", loadCart),
    );
  }
  const ok = canChange();
  const s = cart.server;
  const kids: Array<Node | string> = [];
  if (v.lines.length === 0) kids.push(el("p", { "data-testid": "empty" }, "your cart is empty"));
  else
    kids.push(
      el(
        "ul",
        {},
        ...v.lines.map(l =>
          el(
            "li",
            {},
            el("span", { "data-testid": "line" }, `${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`),
            " ",
            button("−", "minus", () => changeQty(l.sku, l.name, l.price, l.qty - 1), !ok),
            " ",
            button("+", "plus", () => changeQty(l.sku, l.name, l.price, l.qty + 1), !ok),
            " ",
            button("remove", "remove", () => changeQty(l.sku, l.name, l.price, 0), !ok),
          ),
        ),
      ),
    );

  const amount = (n: number): string => (v.pending ? "updating…" : usd(n));
  kids.push(el("p", { "data-testid": "subtotal" }, `subtotal ${amount(s.subtotal)}`));
  if (s.promo !== null)
    kids.push(el("p", { "data-testid": "discount" }, `discount ${v.pending ? "updating…" : `-${usd(s.discount)}`}`));
  kids.push(el("p", { "data-testid": "delivery" }, `delivery ${amount(s.delivery)}`));
  kids.push(el("p", { "data-testid": "total" }, `total ${amount(s.total)}`));

  kids.push(el("p", { "data-testid": "promo" }, v.promoText));
  if (v.promo !== null) kids.push(button("remove", "remove-promo", removePromoNow, !ok));
  kids.push(promoInput, " ", button("apply", "apply", applyCode, !ok));
  if (cart.promo) kids.push(el("p", { "data-testid": "promo-error" }, `promo error: ${cart.promo.msg}`));

  const placeable = ok && v.lines.length > 0 && !v.pending;
  kids.push(button("place order", "place-order", placeNow, !placeable));
  if (cart.orderStatus) kids.push(el("p", { "data-testid": "order-status" }, cart.orderStatus));
  if (cart.order) kids.push(el("p", { "data-testid": "order-error" }, `order error: ${cart.order.msg}`));

  return el("section", {}, ...kids);
}

function ordersView(): HTMLElement {
  if (!orders) return el("section", {});
  const o = orders;
  const list = o.list;
  const box = el("div", { "data-testid": "orders" });
  if (list.s === "loading") box.append(el("p", {}, "loading orders"));
  else if (list.s === "error") box.append(el("p", {}, `orders error: ${list.msg}`));
  else {
    box.append(
      el(
        "ul",
        {},
        ...list.v.map(r => {
          const b = button(`#${r.id} · ${r.items} items · ${usd(r.total)} · ${r.status}`, "order", () => selectOrder(o, r.id));
          b.setAttribute("aria-pressed", String(o.selected === r.id));
          return el("li", {}, b);
        }),
      ),
    );
  }

  const detail = el("div", { "data-testid": "order-detail" });
  if (o.selected === null) detail.append(el("p", {}, "select an order"));
  else {
    const id = o.selected;
    const row = list.s === "ready" ? list.v.find(r => r.id === id) : undefined;
    detail.append(el("p", {}, `order #${id} · ${row?.status ?? ""}`));
    if (row?.status === "placed") detail.append(button("cancel", "cancel", () => cancelNow(o, id)));
    const d = o.detail;
    if (d.s === "loading") detail.append(el("p", {}, "loading order"));
    else if (d.s === "error") detail.append(el("p", {}, `order error: ${d.msg}`));
    else {
      const lines = d.v;
      detail.append(
        el("ul", {}, ...lines.map(l => el("li", { "data-testid": "order-line" }, `${l.name} × ${l.qty}`))),
        button("reorder", "reorder", () => reorderNow(id, lines), !canChange()),
      );
    }
    if (cancelErr && cancelErr.orderId === id) detail.append(el("p", {}, `cancel error: ${cancelErr.msg}`));
    if (reorderErr && reorderErr.orderId === id) detail.append(el("p", {}, `reorder error: ${reorderErr.msg}`));
  }
  return el("section", {}, box, detail);
}

function render(): void {
  const v = view();
  const kids: Node[] = [headerView(v)];
  if (cart.change) kids.push(el("p", { "data-testid": "change-error" }, `change error: ${cart.change.msg}`));
  kids.push(page === "shop" ? shopView(v) : page === "cart" ? cartView(v) : ordersView());
  root.replaceChildren(...kids);
}

export default function mount(host: HTMLElement): void {
  root = host;
  promoInput = document.createElement("input");
  promoInput.type = "text";
  promoInput.placeholder = "promo code";
  promoInput.setAttribute("aria-label", "promo code");
  promoInput.setAttribute("data-testid", "promo-input");
  page = "shop";
  shop = { aisle: "fruit", products: { s: "loading" }, token: 0 };
  orders = null;
  loadCart();
  loadProducts(shop);
}
