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

type Tab = "shop" | "cart" | "orders";

// Changes to the cart that the server has not answered yet. They are shown on top of the last answer.
type PromoOp = { id: number; kind: "promo"; code: string | null }; // null removes the promo
type Op =
  | { id: number; kind: "qty"; sku: string; qty: number }
  | PromoOp
  | { id: number; kind: "reorder"; lines: Line[] };

type ShopView = {
  alive: boolean;
  token: number;
  aisle: Aisle;
  status: "loading" | "ok" | "error";
  products: Product[];
  error: string;
};

type Failure = { id: number; message: string };

type OrdersView = {
  alive: boolean;
  status: "loading" | "ok" | "error";
  list: Order[];
  listError: string;
  cancelling: Set<number>;
  selected: number | null;
  detailToken: number;
  detail: "loading" | "ok" | "error";
  lines: Line[];
  detailError: string;
  cancelErr: Failure | null;
  cancelAfter: number;
  reorderErr: Failure | null;
  reorderAfter: number;
};

type Kid = Node | string | null | undefined | false;
type Opts = {
  testid?: string;
  text?: string;
  value?: string;
  disabled?: boolean;
  cls?: string;
  attrs?: Record<string, string>;
  click?: () => void;
  input?: (value: string) => void;
};

const usd = (cents: number): string => `$${(cents / 100).toFixed(2)}`;
const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Builds an element. Text is always set with textContent, never as HTML. */
function el(tag: string, o: Opts = {}, ...kids: Kid[]): HTMLElement {
  const n = document.createElement(tag);
  if (o.testid !== undefined) n.setAttribute("data-testid", o.testid);
  if (o.cls !== undefined) n.className = o.cls;
  if (o.text !== undefined) n.textContent = o.text;
  if (o.disabled) (n as HTMLButtonElement).disabled = true;
  if (o.value !== undefined) (n as HTMLInputElement).value = o.value;
  for (const [k, v] of Object.entries(o.attrs ?? {})) n.setAttribute(k, v);
  if (o.click) n.addEventListener("click", o.click);
  if (o.input) {
    const f = o.input;
    n.addEventListener("input", () => f((n as HTMLInputElement).value));
  }
  n.append(...kids.filter((k): k is Node | string => k !== null && k !== undefined && k !== false));
  return n;
}

export default function mount(root: HTMLElement): void {
  // What the app knows of each product, from the aisles it has loaded.
  const catalog = new Map<string, { name: string; price: number }>();

  let current: Tab = "shop";
  let shop: ShopView | null = null;
  let orders: OrdersView | null = null;

  // The cart belongs to the whole app.
  let base: Cart | null = null;        // the server's last answer
  let cartLoading = false;
  let cartLoadError: string | null = null;
  let ops: Op[] = [];                  // changes waiting for the server, oldest first
  let seq = 0;                         // ids for ops; an op's id is also its place in time
  let changeError: string | null = null;
  let changeErrorAfter = 0;            // quantity changes with a larger id may clear changeError
  let promoInput = "";
  let promoError: string | null = null;
  let promoErrorAfter = 0;
  let placing = false;
  let orderStatus = "";
  let orderError: string | null = null;
  let orderErrorAfter = 0;

  const locked = (): boolean => base === null || placing;
  const settled = (): boolean => ops.length === 0;
  const lastPromo = (): PromoOp | undefined =>
    ops.filter((o): o is PromoOp => o.kind === "promo").at(-1);
  const removeOp = (id: number): void => {
    ops = ops.filter(o => o.id !== id);
  };

  /** the cart as the screen shows it: the last answer with the waiting changes applied */
  function shown(): Line[] {
    const lines = (base?.lines ?? []).map(l => ({ ...l }));
    for (const op of ops) {
      if (op.kind === "qty") {
        const i = lines.findIndex(l => l.sku === op.sku);
        if (i >= 0) {
          if (op.qty > 0) lines[i].qty = op.qty;
          else lines.splice(i, 1);
        } else {
          const p = catalog.get(op.sku);
          if (p && op.qty > 0) lines.push({ sku: op.sku, name: p.name, price: p.price, qty: op.qty });
        }
      } else if (op.kind === "reorder") {
        for (const l of op.lines) {
          const i = lines.findIndex(x => x.sku === l.sku);
          if (i >= 0) lines[i].qty += l.qty;
          else lines.push({ ...l });
        }
      }
    }
    return lines.filter(l => l.qty > 0);
  }
  const shownQty = (sku: string): number => shown().find(l => l.sku === sku)?.qty ?? 0;

  function changeErrorEl(): Kid {
    return changeError !== null ? el("p", { testid: "change-error", text: `change error: ${changeError}` }) : null;
  }

  // ---- the cart ----

  async function loadCart(): Promise<void> {
    cartLoading = true;
    cartLoadError = null;
    render();
    try {
      base = await fetchCart();
    } catch (e) {
      cartLoadError = msg(e);
    } finally {
      cartLoading = false;
      render();
    }
  }

  function setQty(sku: string, qty: number): void {
    const id = ++seq;
    ops.push({ id, kind: "qty", sku, qty });
    render();
    setQuantity(sku, qty).then(
      cart => {
        removeOp(id);
        base = cart;
        if (id > changeErrorAfter) changeError = null;
        render();
      },
      e => {
        removeOp(id);
        changeError = msg(e);
        changeErrorAfter = seq;
        render();
      },
    );
  }

  function sendPromo(code: string | null): void {
    const id = ++seq;
    ops.push({ id, kind: "promo", code });
    render();
    const call = code === null ? removePromo() : applyPromo(code);
    call.then(
      cart => {
        removeOp(id);
        base = cart;
        if (id > promoErrorAfter) promoError = null;
        if (code !== null && promoInput.trim() === code) promoInput = "";
        render();
      },
      e => {
        removeOp(id);
        promoError = msg(e);
        promoErrorAfter = seq;
        render();
      },
    );
  }

  function applyClick(): void {
    const field = root.querySelector<HTMLInputElement>('[data-testid="promo-input"]');
    if (field) promoInput = field.value;
    const code = promoInput.trim();
    if (code !== "") sendPromo(code);
  }

  function placeNow(): void {
    if (base === null || base.lines.length === 0 || !settled() || placing) return;
    const id = ++seq;
    placing = true;
    orderStatus = "placing order…";
    render();
    placeOrder().then(
      res => {
        placing = false;
        base = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };
        orderStatus = `order #${res.id} placed · ${usd(res.total)}`;
        if (id > orderErrorAfter) orderError = null;
        render();
      },
      e => {
        placing = false;
        orderStatus = "";
        orderError = msg(e);
        orderErrorAfter = seq;
        render();
      },
    );
  }

  // ---- the shop page ----

  function newShop(): ShopView {
    return { alive: true, token: 0, aisle: "fruit", status: "loading", products: [], error: "" };
  }

  function loadAisle(v: ShopView): void {
    const token = ++v.token;
    v.status = "loading";
    v.products = [];
    v.error = "";
    render();
    fetchProducts(v.aisle).then(
      list => {
        for (const p of list) catalog.set(p.sku, { name: p.name, price: p.price });
        if (!v.alive || v.token !== token) return;
        v.products = list;
        v.status = "ok";
        render();
      },
      e => {
        if (!v.alive || v.token !== token) return;
        v.status = "error";
        v.error = msg(e);
        render();
      },
    );
  }

  function shopPage(v: ShopView): HTMLElement {
    const aisles: Aisle[] = ["fruit", "bakery", "dairy"];
    const items: Kid[] = [];
    if (v.status === "loading") {
      items.push(el("p", { text: "loading" }));
    } else if (v.status === "error") {
      items.push(
        el("p", { text: `error: ${v.error}` }),
        el("button", { testid: "retry", text: "retry", click: () => loadAisle(v) }),
      );
    } else {
      for (const p of v.products) {
        const q = shownQty(p.sku);
        items.push(
          el("div", { cls: "row" },
            el("div", { testid: "product", text: `${p.name} · ${usd(p.price)} · ${p.stock} left${q > 0 ? ` · in cart: ${q}` : ""}` }),
            el("button", {
              testid: "add",
              text: "add",
              disabled: locked() || q >= p.stock,
              click: () => setQty(p.sku, shownQty(p.sku) + 1),
            })),
        );
      }
    }
    return el("section", {},
      el("div", { cls: "aisles" },
        ...aisles.map(a => el("button", {
          testid: `aisle-${a}`,
          text: a,
          attrs: { "aria-pressed": String(v.aisle === a) },
          click: () => {
            if (v.aisle !== a) {
              v.aisle = a;
              loadAisle(v);
            }
          },
        }))),
      el("div", { testid: "products" }, ...items),
      changeErrorEl());
  }

  // ---- the cart page ----

  function cartPage(): HTMLElement {
    const kids: Kid[] = [];
    if (cartLoading) {
      kids.push(el("p", { text: "loading cart" }));
    } else if (cartLoadError !== null) {
      kids.push(
        el("p", { text: `cart error: ${cartLoadError}` }),
        el("button", { testid: "retry-cart", text: "retry", click: () => void loadCart() }),
      );
    }

    const promoOp = lastPromo();
    const appliedCode = promoOp === undefined && base !== null ? base.promo : null;

    if (base) {
      const lines = shown();
      if (lines.length === 0) kids.push(el("p", { testid: "empty", text: "your cart is empty" }));
      for (const l of lines) {
        kids.push(
          el("div", { cls: "row" },
            el("div", { testid: "line", text: `${l.name} × ${l.qty} · ${usd(l.price * l.qty)}` }),
            el("button", { testid: "minus", text: "−", disabled: locked(), click: () => setQty(l.sku, shownQty(l.sku) - 1) }),
            el("button", { testid: "plus", text: "+", disabled: locked(), click: () => setQty(l.sku, shownQty(l.sku) + 1) }),
            el("button", { testid: "remove", text: "remove", disabled: locked(), click: () => setQty(l.sku, 0) })),
        );
      }
      // Amounts are the server's; while a change is waiting they read updating.
      const known = settled();
      const row = (label: string, cents: number, sign = ""): string =>
        known ? `${label} ${sign}${usd(cents)}` : `${label} updating…`;
      kids.push(el("div", { testid: "subtotal", text: row("subtotal", base.subtotal) }));
      if (appliedCode !== null) kids.push(el("div", { testid: "discount", text: row("discount", base.discount, "-") }));
      kids.push(
        el("div", { testid: "delivery", text: row("delivery", base.delivery) }),
        el("div", { testid: "total", text: row("total", base.total) }),
      );
    }

    const promoText = promoOp
      ? promoOp.code === null ? "no promo" : `applying ${promoOp.code}…`
      : appliedCode !== null ? `promo ${appliedCode}` : "no promo";
    kids.push(el("div", { testid: "promo", text: promoText }));
    if (appliedCode !== null) {
      kids.push(el("button", { testid: "remove-promo", text: "remove", disabled: locked(), click: () => sendPromo(null) }));
    }
    kids.push(
      el("div", { cls: "row" },
        el("input", {
          testid: "promo-input",
          value: promoInput,
          attrs: { type: "text", "aria-label": "promo code" },
          input: value => {
            promoInput = value;
          },
        }),
        el("button", { testid: "apply", text: "apply", disabled: locked(), click: applyClick })),
    );
    if (promoError !== null) kids.push(el("p", { testid: "promo-error", text: `promo error: ${promoError}` }));

    const canPlace = base !== null && base.lines.length > 0 && settled() && !placing;
    kids.push(el("button", { testid: "place-order", text: "place order", disabled: !canPlace, click: placeNow }));
    if (orderStatus !== "") kids.push(el("p", { testid: "order-status", text: orderStatus }));
    if (orderError !== null) kids.push(el("p", { testid: "order-error", text: `order error: ${orderError}` }));
    kids.push(changeErrorEl());
    return el("section", {}, ...kids);
  }

  // ---- the orders page ----

  function newOrders(): OrdersView {
    return {
      alive: true,
      status: "loading",
      list: [],
      listError: "",
      cancelling: new Set(),
      selected: null,
      detailToken: 0,
      detail: "loading",
      lines: [],
      detailError: "",
      cancelErr: null,
      cancelAfter: 0,
      reorderErr: null,
      reorderAfter: 0,
    };
  }

  function loadOrders(v: OrdersView): void {
    fetchOrders().then(
      list => {
        if (!v.alive) return;
        v.list = list;
        v.status = "ok";
        render();
      },
      e => {
        if (!v.alive) return;
        v.status = "error";
        v.listError = msg(e);
        render();
      },
    );
  }

  const statusOf = (v: OrdersView, o: Order): string => (v.cancelling.has(o.id) ? "cancelled" : o.status);

  function selectOrder(v: OrdersView, id: number): void {
    if (v.selected === id) return;
    const token = ++v.detailToken;
    v.selected = id;
    v.detail = "loading";
    v.lines = [];
    v.detailError = "";
    v.cancelErr = null;
    v.reorderErr = null;
    render();
    fetchOrder(id).then(
      o => {
        if (!v.alive || v.detailToken !== token) return;
        v.lines = o.lines;
        v.detail = "ok";
        render();
      },
      e => {
        if (!v.alive || v.detailToken !== token) return;
        v.detail = "error";
        v.detailError = msg(e);
        render();
      },
    );
  }

  function cancelSel(v: OrdersView, o: Order): void {
    const id = ++seq;
    v.cancelling.add(o.id);
    render();
    cancelOrder(o.id).then(
      () => {
        v.cancelling.delete(o.id);
        o.status = "cancelled";
        if (v.alive && id > v.cancelAfter) v.cancelErr = null;
        render();
      },
      e => {
        v.cancelling.delete(o.id);
        if (v.alive) {
          v.cancelErr = { id: o.id, message: msg(e) };
          v.cancelAfter = seq;
        }
        render();
      },
    );
  }

  function reorderSel(v: OrdersView, id: number, lines: Line[]): void {
    const opId = ++seq;
    ops.push({ id: opId, kind: "reorder", lines: lines.map(l => ({ ...l })) });
    render();
    reorder(id).then(
      cart => {
        removeOp(opId);
        base = cart;
        if (v.alive && opId > v.reorderAfter) v.reorderErr = null;
        render();
      },
      e => {
        removeOp(opId);
        if (v.alive) {
          v.reorderErr = { id, message: msg(e) };
          v.reorderAfter = seq;
        }
        render();
      },
    );
  }

  function ordersPage(v: OrdersView): HTMLElement {
    const list: Kid[] = [];
    if (v.status === "loading") {
      list.push(el("p", { text: "loading orders" }));
    } else if (v.status === "error") {
      list.push(el("p", { text: `orders error: ${v.listError}` }));
    } else {
      for (const o of v.list) {
        list.push(el("button", {
          testid: "order",
          text: `#${o.id} · ${o.items} items · ${usd(o.total)} · ${statusOf(v, o)}`,
          attrs: { "aria-pressed": String(v.selected === o.id) },
          click: () => selectOrder(v, o.id),
        }));
      }
    }

    const sel = v.selected;
    const detail: Kid[] = [];
    if (sel === null) {
      detail.push(el("p", { text: "select an order" }));
    } else {
      const o = v.list.find(x => x.id === sel);
      const st = o ? statusOf(v, o) : "";
      detail.push(el("p", { text: `order #${sel} · ${st}` }));
      if (v.detail === "loading") {
        detail.push(el("p", { text: "loading order" }));
      } else if (v.detail === "error") {
        detail.push(el("p", { text: `order error: ${v.detailError}` }));
      } else {
        for (const l of v.lines) detail.push(el("div", { testid: "order-line", text: `${l.name} × ${l.qty}` }));
        detail.push(el("button", {
          testid: "reorder",
          text: "reorder",
          disabled: locked(),
          click: () => reorderSel(v, sel, v.lines),
        }));
      }
      if (o && st === "placed") {
        detail.push(el("button", { testid: "cancel", text: "cancel", click: () => cancelSel(v, o) }));
      }
      if (v.cancelErr && v.cancelErr.id === sel) {
        detail.push(el("p", { testid: "cancel-error", text: `cancel error: ${v.cancelErr.message}` }));
      }
      if (v.reorderErr && v.reorderErr.id === sel) {
        detail.push(el("p", { testid: "reorder-error", text: `reorder error: ${v.reorderErr.message}` }));
      }
    }

    return el("section", {},
      el("div", { testid: "orders" }, ...list),
      el("div", { testid: "order-detail" }, ...detail),
      changeErrorEl());
  }

  // ---- the shell ----

  function go(tab: Tab): void {
    if (tab === current) return;
    current = tab;
    if (shop) shop.alive = false;
    if (orders) orders.alive = false;
    shop = null;
    orders = null;
    if (tab === "shop") {
      const v = newShop();
      shop = v;
      loadAisle(v);
    } else if (tab === "orders") {
      const v = newOrders();
      orders = v;
      loadOrders(v);
      render();
    } else {
      render();
    }
  }

  const tabBtn = (tab: Tab, label: string): HTMLElement =>
    el("button", {
      testid: `tab-${tab}`,
      text: label,
      attrs: { "aria-current": String(current === tab) },
      click: () => go(tab),
    });

  function shell(): HTMLElement {
    const count = base === null ? "cart" : `cart (${shown().reduce((n, l) => n + l.qty, 0)})`;
    const page =
      current === "shop" && shop ? shopPage(shop)
      : current === "orders" && orders ? ordersPage(orders)
      : cartPage();
    return el("div", {},
      el("header", {},
        el("nav", {}, tabBtn("shop", "Shop"), tabBtn("cart", "Cart"), tabBtn("orders", "Orders")),
        el("span", { testid: "cart-count", text: count })),
      page);
  }

  function render(): void {
    const before = root.querySelector<HTMLInputElement>('[data-testid="promo-input"]');
    const hadFocus = before !== null && document.activeElement === before;
    root.replaceChildren(shell());
    if (hadFocus) {
      const after = root.querySelector<HTMLInputElement>('[data-testid="promo-input"]');
      if (after) {
        after.focus();
        const end = after.value.length;
        after.setSelectionRange(end, end);
      }
    }
  }

  // The app opens on the shop page, with the cart loaded once.
  const first = newShop();
  shop = first;
  loadAisle(first);
  void loadCart();
}
