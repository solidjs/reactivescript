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

type Kind = "shop" | "cart" | "orders";
type Load<T> = { state: "loading" } | { state: "error"; message: string } | { state: "ok"; value: T };
type Detail =
  | { state: "none" }
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "ok"; lines: Line[] };

type ShopPage = { kind: "shop"; aisle: Aisle; products: Load<Product[]>; req: number };
type OrdersPage = {
  kind: "orders";
  orders: Load<Order[]>;
  req: number;
  cancelling: Set<number>; // cancels the server has not answered yet
  selected: number | null;
  detail: Detail;
  detailReq: number;
};
type Page = ShopPage | OrdersPage | { kind: "cart" };

/** a cart write the server has not answered yet, in the order it was sent */
type Op =
  | { kind: "set"; seq: number; sku: string; qty: number; name: string; price: number }
  | { kind: "reorder"; seq: number; orderId: number; lines: Line[] }
  | { kind: "apply"; seq: number; code: string; raw: string }
  | { kind: "remove-promo"; seq: number };

type Promo = { state: "none" } | { state: "applied"; code: string } | { state: "applying"; code: string };

/**
 * An error and the mark of the last decline. An accepted change issued after the mark (its seq is bigger)
 * clears the error; a declined one sets it again.
 */
type Slot = { msg: string | null; mark: number; owner: number | null };
const newSlot = (): Slot => ({ msg: null, mark: 0, owner: null });

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];
const EMPTY_CART: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

const money = (cents: number): string => `$${(cents / 100).toFixed(2)}`;
const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

type Kid = Node | string | null | undefined | false;

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | boolean> = {},
  ...kids: Kid[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === true) node.setAttribute(name, "");
    else if (value !== false) node.setAttribute(name, value);
  }
  for (const kid of kids) if (kid) node.append(kid);
  return node;
}

function button(testid: string, label: string, onClick: () => void, disabled = false): HTMLButtonElement {
  const b = h("button", { type: "button", "data-testid": testid, disabled }, label);
  b.addEventListener("click", () => onClick());
  return b;
}

export default function mount(root: HTMLElement): void {
  // the app's state: the cart belongs to the whole app, the pages do not
  let clock = 0;
  let base: Cart | null = null; // the cart as the server last answered it
  let cartState: "loading" | "error" | "ok" = "loading";
  let cartError = "";
  let pending: Op[] = [];
  let placing = false;
  let orderStatus = "";
  const changeErr = newSlot();
  const promoErr = newSlot();
  const orderErr = newSlot();
  const cancelErr = newSlot();
  const reorderErr = newSlot();
  const known = new Map<string, { name: string; price: number }>();
  let page: Page = { kind: "cart" };

  // DOM that lives as long as the app
  const promoInput = h("input", { type: "text", "data-testid": "promo-input" });
  const cartCount = h("span", { "data-testid": "cart-count" }, "cart");
  const changeEl = h("p", { "data-testid": "change-error" });
  const pageEl = h("main", {});
  const tabButtons: [Kind, HTMLButtonElement][] = [
    ["shop", button("tab-shop", "shop", () => openPage("shop"))],
    ["cart", button("tab-cart", "cart", () => openPage("cart"))],
    ["orders", button("tab-orders", "orders", () => openPage("orders"))],
  ];
  root.replaceChildren(
    h("header", {}, h("nav", {}, ...tabButtons.map(([, b]) => b)), cartCount),
    changeEl,
    pageEl,
  );

  const fail = (s: Slot, message: string, owner: number | null = null): void => {
    s.msg = message;
    s.mark = ++clock;
    s.owner = owner;
  };
  const succeed = (s: Slot, seq: number): void => {
    if (seq > s.mark) s.msg = null;
  };
  const learn = (items: { sku: string; name: string; price: number }[]): void => {
    for (const i of items) known.set(i.sku, { name: i.name, price: i.price });
  };
  const locked = (): boolean => cartState !== "ok" || placing;

  /** the cart as shown: the server's last answer with the unanswered writes applied in the order sent */
  function view(): { lines: Line[]; promo: Promo } {
    const lines: Line[] = (base?.lines ?? []).map(l => ({ ...l }));
    let promo: Promo = base?.promo ? { state: "applied", code: base.promo } : { state: "none" };
    for (const op of pending) {
      if (op.kind === "set") {
        const i = lines.findIndex(l => l.sku === op.sku);
        if (op.qty <= 0) {
          if (i >= 0) lines.splice(i, 1);
        } else if (i >= 0) {
          lines[i] = { ...lines[i], qty: op.qty };
        } else {
          lines.push({ sku: op.sku, name: op.name, price: op.price, qty: op.qty });
        }
      } else if (op.kind === "reorder") {
        for (const add of op.lines) {
          const i = lines.findIndex(l => l.sku === add.sku);
          if (i >= 0) lines[i] = { ...lines[i], qty: lines[i].qty + add.qty };
          else lines.push({ ...add });
        }
      } else if (op.kind === "apply") {
        promo = { state: "applying", code: op.code };
      } else {
        promo = { state: "none" };
      }
    }
    return { lines, promo };
  }
  const qtyOf = (sku: string): number => view().lines.find(l => l.sku === sku)?.qty ?? 0;
  const canPlace = (): boolean => cartState === "ok" && !placing && pending.length === 0 && view().lines.length > 0;
  const statusOf = (p: OrdersPage, o: Order): Order["status"] => (p.cancelling.has(o.id) ? "cancelled" : o.status);

  function renderAll(): void {
    for (const [kind, b] of tabButtons) b.setAttribute("aria-current", String(page.kind === kind));
    const count = view().lines.reduce((n, l) => n + l.qty, 0);
    cartCount.textContent = cartState === "ok" ? `cart (${count})` : "cart";
    changeEl.textContent = changeErr.msg === null ? "" : `change error: ${changeErr.msg}`;
    const focused = document.activeElement === promoInput;
    pageEl.replaceChildren(...renderPage());
    if (focused) promoInput.focus();
  }

  function renderPage(): Node[] {
    const p = page;
    if (p.kind === "shop") return renderShop(p);
    if (p.kind === "orders") return renderOrders(p);
    return renderCart();
  }

  // ---- the shop page

  function renderShop(p: ShopPage): Node[] {
    const aisles = h(
      "nav",
      {},
      ...AISLES.map(a => {
        const b = button(`aisle-${a}`, a, () => chooseAisle(p, a));
        b.setAttribute("aria-pressed", String(p.aisle === a));
        return b;
      }),
    );
    const products = h("div", { "data-testid": "products" });
    const st = p.products;
    if (st.state === "loading") {
      products.append("loading");
    } else if (st.state === "error") {
      products.append(h("span", {}, `error: ${st.message}`), button("retry", "retry", () => loadProducts(p)));
    } else {
      for (const prod of st.value) {
        const qty = qtyOf(prod.sku);
        const text = `${prod.name} · ${money(prod.price)} · ${prod.stock} left${qty > 0 ? ` · in cart: ${qty}` : ""}`;
        products.append(
          h(
            "div",
            { class: "row" },
            h("span", { "data-testid": "product" }, text),
            button("add", "add", () => issueSet(prod.sku, qtyOf(prod.sku) + 1), locked() || qty >= prod.stock),
          ),
        );
      }
    }
    return [aisles, products];
  }

  function chooseAisle(p: ShopPage, aisle: Aisle): void {
    if (p.aisle === aisle) return;
    p.aisle = aisle;
    loadProducts(p);
  }

  function loadProducts(p: ShopPage): void {
    const req = ++p.req;
    p.products = { state: "loading" };
    renderAll();
    fetchProducts(p.aisle).then(
      list => {
        if (page !== p || p.req !== req) return;
        learn(list);
        p.products = { state: "ok", value: list };
        renderAll();
      },
      e => {
        if (page !== p || p.req !== req) return;
        p.products = { state: "error", message: errText(e) };
        renderAll();
      },
    );
  }

  // ---- the cart page

  function renderCart(): Node[] {
    if (cartState === "loading") return [h("p", { "data-testid": "cart-status" }, "loading cart")];
    if (cartState === "error") {
      return [
        h("p", { "data-testid": "cart-status" }, `cart error: ${cartError}`),
        button("retry-cart", "retry-cart", loadCart),
      ];
    }
    const b = base;
    if (!b) return [];
    const v = view();
    const busy = pending.length > 0;
    const out: Node[] = [];

    if (v.lines.length === 0) {
      out.push(h("p", { "data-testid": "empty" }, "your cart is empty"));
    } else {
      out.push(
        h(
          "div",
          { "data-testid": "lines" },
          ...v.lines.map(l =>
            h(
              "div",
              { class: "row" },
              h("span", { "data-testid": "line" }, `${l.name} × ${l.qty} · ${money(l.price * l.qty)}`),
              button("minus", "minus", () => issueSet(l.sku, Math.max(0, qtyOf(l.sku) - 1)), locked()),
              button("plus", "plus", () => issueSet(l.sku, qtyOf(l.sku) + 1), locked()),
              button("remove", "remove", () => issueSet(l.sku, 0), locked()),
            ),
          ),
        ),
      );
    }

    const amount = (n: number): string => (busy ? "updating…" : money(n));
    out.push(h("p", { "data-testid": "subtotal" }, `subtotal ${amount(b.subtotal)}`));
    if (v.promo.state === "applied") {
      out.push(h("p", { "data-testid": "discount" }, `discount ${busy ? "updating…" : `-${money(b.discount)}`}`));
    }
    out.push(h("p", { "data-testid": "delivery" }, `delivery ${amount(b.delivery)}`));
    out.push(h("p", { "data-testid": "total" }, `total ${amount(b.total)}`));

    const promoText =
      v.promo.state === "applied"
        ? `promo ${v.promo.code}`
        : v.promo.state === "applying"
          ? `applying ${v.promo.code}…`
          : "no promo";
    out.push(
      h(
        "div",
        { class: "row" },
        h("span", { "data-testid": "promo" }, promoText),
        v.promo.state === "applied" ? button("remove-promo", "remove", removePromoNow, locked()) : null,
      ),
    );
    out.push(h("div", { class: "row" }, promoInput, button("apply", "apply", applyNow, locked())));
    if (promoErr.msg !== null) out.push(h("p", { "data-testid": "promo-error" }, `promo error: ${promoErr.msg}`));

    out.push(h("div", { class: "row" }, button("place-order", "place order", placeNow, !canPlace())));
    out.push(h("p", { "data-testid": "order-status" }, orderStatus));
    if (orderErr.msg !== null) out.push(h("p", { "data-testid": "order-error" }, `order error: ${orderErr.msg}`));
    return out;
  }

  function loadCart(): void {
    cartState = "loading";
    cartError = "";
    renderAll();
    fetchCart().then(
      c => {
        base = c;
        learn(c.lines);
        cartState = "ok";
        renderAll();
      },
      e => {
        cartState = "error";
        cartError = errText(e);
        renderAll();
      },
    );
  }

  /** a quantity change: shown at once, sent, and settled when the server answers */
  function issueSet(sku: string, qty: number): void {
    if (locked()) return;
    const k = known.get(sku);
    const op: Op = { kind: "set", seq: ++clock, sku, qty, name: k?.name ?? sku, price: k?.price ?? 0 };
    pending.push(op);
    setQuantity(sku, qty).then(
      c => settle(op, c),
      e => settleFail(op, errText(e)),
    );
    renderAll();
  }

  function applyNow(): void {
    const raw = promoInput.value;
    const code = raw.trim();
    if (!code || locked()) return;
    const op: Op = { kind: "apply", seq: ++clock, code, raw };
    pending.push(op);
    applyPromo(code).then(
      c => settle(op, c),
      e => settleFail(op, errText(e)),
    );
    renderAll();
  }

  function removePromoNow(): void {
    if (locked()) return;
    const op: Op = { kind: "remove-promo", seq: ++clock };
    pending.push(op);
    removePromo().then(
      c => settle(op, c),
      e => settleFail(op, errText(e)),
    );
    renderAll();
  }

  function placeNow(): void {
    if (!canPlace()) return;
    const seq = ++clock;
    placing = true;
    orderStatus = "placing order…";
    renderAll();
    placeOrder().then(
      r => {
        placing = false;
        base = EMPTY_CART;
        orderStatus = `order #${r.id} placed · ${money(r.total)}`;
        succeed(orderErr, seq);
        renderAll();
      },
      e => {
        placing = false;
        orderStatus = "";
        fail(orderErr, errText(e));
        renderAll();
      },
    );
    renderAll();
  }

  /** an accepted cart write: the server's cart is the new base, and the write leaves the pending list */
  function settle(op: Op, cart: Cart): void {
    pending = pending.filter(o => o !== op);
    base = cart;
    learn(cart.lines);
    if (op.kind === "set") {
      succeed(changeErr, op.seq);
    } else if (op.kind === "apply") {
      succeed(promoErr, op.seq);
      if (promoInput.value === op.raw) promoInput.value = "";
    } else if (op.kind === "remove-promo") {
      succeed(promoErr, op.seq);
    } else {
      succeed(reorderErr, op.seq);
    }
    renderAll();
  }

  /** a declined cart write: it leaves the pending list, so what it changed goes back */
  function settleFail(op: Op, message: string): void {
    pending = pending.filter(o => o !== op);
    if (op.kind === "set") fail(changeErr, message);
    else if (op.kind === "reorder") fail(reorderErr, message, op.orderId);
    else fail(promoErr, message);
    renderAll();
  }

  // ---- the orders page

  function renderOrders(p: OrdersPage): Node[] {
    const list = h("div", { "data-testid": "orders" });
    const ls = p.orders;
    if (ls.state === "loading") {
      list.append("loading orders");
    } else if (ls.state === "error") {
      list.append(`orders error: ${ls.message}`);
    } else {
      for (const o of ls.value) {
        const status = statusOf(p, o);
        list.append(
          button(
            "order",
            `#${o.id} · ${o.items} items · ${money(o.total)} · ${status}`,
            () => selectOrder(p, o.id),
          ),
        );
      }
    }

    const detail = h("div", { "data-testid": "order-detail" });
    const id = p.selected;
    if (id === null) {
      detail.append("select an order");
    } else {
      const o = ls.state === "ok" ? ls.value.find(x => x.id === id) : undefined;
      const status: string = o ? statusOf(p, o) : "";
      detail.append(h("p", {}, `order #${id} · ${status}`));
      const d = p.detail;
      if (d.state === "loading") {
        detail.append(h("p", {}, "loading order"));
      } else if (d.state === "error") {
        detail.append(h("p", {}, `order error: ${d.message}`));
      } else if (d.state === "ok") {
        for (const l of d.lines) {
          detail.append(h("p", { "data-testid": "order-line" }, `${l.name} × ${l.qty}`));
        }
      }
      if (o && status === "placed") detail.append(button("cancel", "cancel", () => cancelSel(p)));
      if (d.state === "ok") detail.append(button("reorder", "reorder", () => reorderSel(p), locked()));
      if (cancelErr.msg !== null && cancelErr.owner === id) detail.append(h("p", {}, `cancel error: ${cancelErr.msg}`));
      if (reorderErr.msg !== null && reorderErr.owner === id) {
        detail.append(h("p", {}, `reorder error: ${reorderErr.msg}`));
      }
    }
    return [list, detail];
  }

  function loadOrders(p: OrdersPage): void {
    const req = ++p.req;
    p.orders = { state: "loading" };
    renderAll();
    fetchOrders().then(
      list => {
        if (page !== p || p.req !== req) return;
        p.orders = { state: "ok", value: list };
        renderAll();
      },
      e => {
        if (page !== p || p.req !== req) return;
        p.orders = { state: "error", message: errText(e) };
        renderAll();
      },
    );
  }

  function selectOrder(p: OrdersPage, id: number): void {
    if (p.selected === id && p.detail.state !== "error") return;
    p.selected = id;
    p.detail = { state: "loading" };
    const req = ++p.detailReq;
    Object.assign(cancelErr, newSlot());
    Object.assign(reorderErr, newSlot());
    renderAll();
    fetchOrder(id).then(
      o => {
        if (page !== p || p.detailReq !== req) return;
        learn(o.lines);
        p.detail = { state: "ok", lines: o.lines };
        renderAll();
      },
      e => {
        if (page !== p || p.detailReq !== req) return;
        p.detail = { state: "error", message: errText(e) };
        renderAll();
      },
    );
  }

  function cancelSel(p: OrdersPage): void {
    const id = p.selected;
    if (id === null || p.cancelling.has(id)) return;
    const row = p.orders.state === "ok" ? p.orders.value.find(x => x.id === id) : undefined;
    if (!row || statusOf(p, row) !== "placed") return;
    const seq = ++clock;
    p.cancelling.add(id);
    renderAll();
    cancelOrder(id).then(
      () => {
        p.cancelling.delete(id);
        if (p.orders.state === "ok") {
          const r = p.orders.value.find(x => x.id === id);
          if (r) r.status = "cancelled";
        }
        succeed(cancelErr, seq);
        renderAll();
      },
      e => {
        p.cancelling.delete(id);
        fail(cancelErr, errText(e), id);
        renderAll();
      },
    );
  }

  function reorderSel(p: OrdersPage): void {
    const id = p.selected;
    const d = p.detail;
    if (id === null || d.state !== "ok" || locked()) return;
    const op: Op = { kind: "reorder", seq: ++clock, orderId: id, lines: d.lines.map(l => ({ ...l })) };
    pending.push(op);
    reorder(id).then(
      c => settle(op, c),
      e => settleFail(op, errText(e)),
    );
    renderAll();
  }

  // ---- pages

  function openPage(kind: Kind): void {
    if (page.kind === kind) return;
    if (kind === "shop") {
      const p: ShopPage = { kind, aisle: "fruit", products: { state: "loading" }, req: 0 };
      page = p;
      loadProducts(p);
    } else if (kind === "orders") {
      const p: OrdersPage = {
        kind,
        orders: { state: "loading" },
        req: 0,
        cancelling: new Set(),
        selected: null,
        detail: { state: "none" },
        detailReq: 0,
      };
      page = p;
      Object.assign(cancelErr, newSlot());
      Object.assign(reorderErr, newSlot());
      loadOrders(p);
    } else {
      page = { kind: "cart" };
    }
    renderAll();
  }

  openPage("shop");
  loadCart();
}
