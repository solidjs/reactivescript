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

// ---------- small types and helpers ----------

type Stamp = { at: number };
type Loadable<T> = { status: "loading" } | { status: "error"; message: string } | { status: "ok"; value: T };
type PageName = "shop" | "cart" | "orders";
type Page = { el: HTMLElement; render: () => void };
type Shown = { lines: Line[]; promo: string | null; applying: string | null; pending: boolean };
type Opts = { text?: string; testid?: string; onClick?: () => void };

/** a cart write the app has sent and the server has not answered yet */
type Op =
  | { id: number; sentAt: number; kind: "qty"; sku: string; name: string; price: number; qty: number }
  | { id: number; sentAt: number; kind: "apply"; code: string }
  | { id: number; sentAt: number; kind: "unpromo" }
  | { id: number; sentAt: number; kind: "reorder"; lines: Line[] };

const AISLES: { aisle: Aisle; label: string }[] = [
  { aisle: "fruit", label: "Fruit" },
  { aisle: "bakery", label: "Bakery" },
  { aisle: "dairy", label: "Dairy" },
];

const EMPTY_CART: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

const usd = (cents: number): string => `$${(cents / 100).toFixed(2)}`;
const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const ok = <T>(value: T): Loadable<T> => ({ status: "ok", value });

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts: Opts = {},
  ...kids: Node[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (opts.text !== undefined) node.textContent = opts.text;
  if (opts.testid !== undefined) node.dataset.testid = opts.testid;
  if (opts.onClick) node.addEventListener("click", opts.onClick);
  if (node instanceof HTMLButtonElement) node.type = "button";
  node.append(...kids);
  return node;
}

// ---------- the app ----------

/**
 * The whole app. The cart lives here, shared by every page: the last answer from the server (`cart`)
 * plus the writes still in the air (`ops`), which are shown at once on top of it.
 */
function createApp(): HTMLElement {
  let clock = 0;
  let nextId = 1;
  let pageGen = 0; // bumped whenever the open page changes, so answers for a discarded page are ignored

  let cart: Loadable<Cart> = { status: "loading" };
  let ops: Op[] = [];
  let placing = false;
  let orderStatus = "";
  let orderError: string | null = null;
  let changeError: ({ message: string } & Stamp) | null = null;
  let promoError: ({ message: string } & Stamp) | null = null;

  const tick = (): number => ++clock;
  const blocked = (): boolean => cart.status !== "ok" || placing;
  const removeOp = (id: number): void => {
    ops = ops.filter((o) => o.id !== id);
  };
  const changeErrorText = (): string => (changeError ? `change error: ${changeError.message}` : "");

  /** the cart as the screen shows it: the server's last answer with the writes in the air applied */
  const shown = (): Shown | null => {
    if (cart.status !== "ok") return null;
    const base = cart.value;
    const lines: Line[] = base.lines.map((l) => ({ ...l }));
    let applying: string | null = null;
    let removing = false;
    for (const op of ops) {
      if (op.kind === "qty") {
        const i = lines.findIndex((l) => l.sku === op.sku);
        if (op.qty === 0) {
          if (i >= 0) lines.splice(i, 1);
        } else if (i >= 0) {
          lines[i] = { ...lines[i], qty: op.qty };
        } else {
          lines.push({ sku: op.sku, name: op.name, price: op.price, qty: op.qty });
        }
      } else if (op.kind === "reorder") {
        for (const add of op.lines) {
          const i = lines.findIndex((l) => l.sku === add.sku);
          if (i >= 0) lines[i] = { ...lines[i], qty: lines[i].qty + add.qty };
          else lines.push({ ...add });
        }
      } else if (op.kind === "apply") {
        applying = op.code;
        removing = false;
      } else {
        applying = null;
        removing = true;
      }
    }
    const promo = applying !== null || removing ? null : base.promo;
    return { lines, promo, applying, pending: ops.length > 0 };
  };
  const qtyOf = (s: Shown | null, sku: string): number => s?.lines.find((l) => l.sku === sku)?.qty ?? 0;

  // ----- the header: tabs and the cart badge -----

  const cartCount = h("span", { testid: "cart-count" });
  cartCount.setAttribute("aria-live", "polite");
  const tabButtons: Record<PageName, HTMLButtonElement> = {
    shop: h("button", { text: "Shop", testid: "tab-shop", onClick: () => show("shop") }),
    cart: h("button", { text: "Cart", testid: "tab-cart", onClick: () => show("cart") }),
    orders: h("button", { text: "Orders", testid: "tab-orders", onClick: () => show("orders") }),
  };
  const main = h("main");
  const root = h("div", {}, h("header", {}, h("nav", {}, tabButtons.shop, tabButtons.cart, tabButtons.orders), cartCount), main);

  const renderHeader = (): void => {
    const s = shown();
    cartCount.textContent = s ? `cart (${s.lines.reduce((n, l) => n + l.qty, 0)})` : "cart";
    for (const name of ["shop", "cart", "orders"] as const) {
      tabButtons[name].setAttribute("aria-selected", String(name === currentName));
    }
  };

  // ----- cart writes -----

  const changeQty = (sku: string, name: string, price: number, qty: number): void => {
    if (blocked()) return;
    const op: Op = { id: nextId++, sentAt: tick(), kind: "qty", sku, name, price, qty };
    ops.push(op);
    refresh();
    setQuantity(sku, qty).then(
      (next) => {
        removeOp(op.id);
        cart = ok(next);
        if (changeError && op.sentAt > changeError.at) changeError = null;
        refresh();
      },
      (e: unknown) => {
        removeOp(op.id);
        changeError = { message: errorText(e), at: tick() };
        refresh();
      },
    );
  };

  const applyCode = (code: string): void => {
    if (blocked()) return;
    const op: Op = { id: nextId++, sentAt: tick(), kind: "apply", code };
    ops.push(op);
    refresh();
    applyPromo(code).then(
      (next) => {
        removeOp(op.id);
        cart = ok(next);
        if (promoError && op.sentAt > promoError.at) promoError = null;
        if (promoInput.value.trim() === code) promoInput.value = "";
        refresh();
      },
      (e: unknown) => {
        removeOp(op.id);
        promoError = { message: errorText(e), at: tick() };
        refresh();
      },
    );
  };

  const removePromoNow = (): void => {
    if (blocked()) return;
    const op: Op = { id: nextId++, sentAt: tick(), kind: "unpromo" };
    ops.push(op);
    refresh();
    removePromo().then(
      (next) => {
        removeOp(op.id);
        cart = ok(next);
        if (promoError && op.sentAt > promoError.at) promoError = null;
        refresh();
      },
      (e: unknown) => {
        removeOp(op.id);
        promoError = { message: errorText(e), at: tick() };
        refresh();
      },
    );
  };

  const reorderNow = (id: number, lines: Line[], onError: (message: string) => void, onOk: (sentAt: number) => void): void => {
    if (blocked()) return;
    const op: Op = { id: nextId++, sentAt: tick(), kind: "reorder", lines: lines.map((l) => ({ ...l })) };
    ops.push(op);
    refresh();
    reorder(id).then(
      (next) => {
        removeOp(op.id);
        cart = ok(next);
        onOk(op.sentAt);
        refresh();
      },
      (e: unknown) => {
        removeOp(op.id);
        onError(errorText(e));
        refresh();
      },
    );
  };

  const placeNow = (): void => {
    const s = shown();
    if (!s || s.pending || placing || s.lines.length === 0) return;
    placing = true;
    refresh();
    placeOrder().then(
      (r) => {
        placing = false;
        cart = ok(EMPTY_CART);
        orderStatus = `order #${r.id} placed · ${usd(r.total)}`;
        orderError = null;
        refresh();
      },
      (e: unknown) => {
        placing = false;
        orderStatus = "";
        orderError = errorText(e);
        refresh();
      },
    );
  };

  const loadCart = (): void => {
    cart = { status: "loading" };
    refresh();
    fetchCart().then(
      (c) => {
        cart = ok(c);
        refresh();
      },
      (e: unknown) => {
        cart = { status: "error", message: errorText(e) };
        refresh();
      },
    );
  };

  // ----- the cart page (kept when the user leaves it) -----

  const cartStatus = h("p");
  cartStatus.setAttribute("aria-live", "polite");
  const retryCart = h("button", { text: "retry", testid: "retry-cart", onClick: () => loadCart() });
  const linesList = h("ul");
  const emptyLine = h("p", { text: "your cart is empty", testid: "empty" });
  const totalsBox = h("div");
  const promoInput = h("input", { testid: "promo-input" });
  promoInput.type = "text";
  promoInput.autocomplete = "off";
  promoInput.placeholder = "promo code";
  const applyBtn = h("button", { text: "apply", testid: "apply" });
  applyBtn.type = "submit";
  const promoForm = h("form", {}, promoInput, applyBtn);
  promoForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const code = promoInput.value.trim();
    if (code) applyCode(code);
  });
  promoInput.addEventListener("input", () => renderCart());
  const promoText = h("p", { testid: "promo" });
  const removePromoBtn = h("button", { text: "remove promo", testid: "remove-promo", onClick: removePromoNow });
  const promoErrorLine = h("p", { testid: "promo-error" });
  const changeErrorCart = h("p", { testid: "change-error" });
  const orderBtn = h("button", { text: "place order", testid: "place-order", onClick: placeNow });
  const orderStatusLine = h("p", { testid: "order-status" });
  orderStatusLine.setAttribute("aria-live", "polite");
  const orderErrorLine = h("p", { testid: "order-error" });

  const lineItem = (l: Line, disabled: boolean): HTMLLIElement => {
    const text = h("span", { testid: "line", text: `${l.name} × ${l.qty} · ${usd(l.price * l.qty)}` });
    const minus = button("−", "minus", () => changeQty(l.sku, l.name, l.price, l.qty - 1));
    const plus = button("+", "plus", () => changeQty(l.sku, l.name, l.price, l.qty + 1));
    const remove = button("remove", "remove", () => changeQty(l.sku, l.name, l.price, 0));
    minus.disabled = disabled;
    plus.disabled = disabled;
    remove.disabled = disabled;
    return h("li", {}, text, minus, plus, remove);
  };

  const renderTotals = (s: Shown | null): void => {
    const state = cart;
    const c = state.status === "ok" ? state.value : null;
    const known = c !== null && s !== null && !s.pending;
    const cell = (testid: string, label: string, value: string | null): HTMLElement =>
      h("p", {
        testid,
        text: `${label} ${value ?? (state.status === "error" ? "—" : "updating…")}`,
      });
    const parts: HTMLElement[] = [
      cell("subtotal", "subtotal", known && c ? usd(c.subtotal) : null),
    ];
    if (s && s.promo !== null) {
      parts.push(cell("discount", "discount", known && c ? `-${usd(c.discount)}` : null));
    }
    parts.push(cell("delivery", "delivery", known && c ? usd(c.delivery) : null));
    parts.push(cell("total", "total", known && c ? usd(c.total) : null));
    totalsBox.replaceChildren(...parts);
  };

  const renderCart = (): void => {
    const s = shown();
    const isBlocked = blocked();
    const state = cart;
    cartStatus.textContent =
      state.status === "loading" ? "loading cart" : state.status === "error" ? `cart error: ${state.message}` : "";
    retryCart.hidden = state.status !== "error";
    linesList.replaceChildren(...(s ? s.lines.map((l) => lineItem(l, isBlocked)) : []));
    emptyLine.hidden = !(s && s.lines.length === 0);
    renderTotals(s);
    promoText.textContent = !s ? "" : s.applying !== null ? `applying ${s.applying}…` : s.promo ? `promo ${s.promo}` : "no promo";
    removePromoBtn.hidden = !s || s.promo === null;
    removePromoBtn.disabled = isBlocked;
    applyBtn.disabled = isBlocked || promoInput.value.trim() === "";
    promoErrorLine.textContent = promoError ? `promo error: ${promoError.message}` : "";
    changeErrorCart.textContent = changeErrorText();
    orderBtn.disabled = isBlocked || !s || s.pending || s.lines.length === 0;
    orderStatusLine.textContent = placing ? "placing order…" : orderStatus;
    orderErrorLine.textContent = orderError ? `order error: ${orderError}` : "";
  };

  const cartPage: Page = {
    el: h(
      "section",
      {},
      cartStatus,
      retryCart,
      linesList,
      emptyLine,
      changeErrorCart,
      totalsBox,
      promoForm,
      promoText,
      removePromoBtn,
      promoErrorLine,
      orderBtn,
      orderStatusLine,
      orderErrorLine,
    ),
    render: renderCart,
  };

  // ----- the shop page (discarded when left) -----

  const shopPage = (): Page => {
    const gen = pageGen;
    const live = (): boolean => gen === pageGen;
    let aisle: Aisle = "fruit";
    let products: Loadable<Product[]> = { status: "loading" };
    let req = 0;

    const aisleButtons = new Map<Aisle, HTMLButtonElement>();
    const aisleRow = h("nav");
    for (const { aisle: a, label } of AISLES) {
      const b = button(label, `aisle-${a}`, () => choose(a));
      aisleButtons.set(a, b);
      aisleRow.append(b);
    }
    const productsBox = h("div", { testid: "products" });
    productsBox.setAttribute("aria-live", "polite");
    const retry = button("retry", "retry", () => load());
    const changeErr = h("p", { testid: "change-error" });

    const productItem = (p: Product, s: Shown | null): HTMLLIElement => {
      const qty = qtyOf(s, p.sku);
      const text = h("span", {
        testid: "product",
        text: `${p.name} · ${usd(p.price)} · ${p.stock} left${qty ? ` · in cart: ${qty}` : ""}`,
      });
      const add = button("add", "add", () => changeQty(p.sku, p.name, p.price, qty + 1));
      add.disabled = blocked() || qty >= p.stock;
      return h("li", {}, text, add);
    };

    const render = (): void => {
      for (const [a, b] of aisleButtons) b.setAttribute("aria-pressed", String(a === aisle));
      const p = products;
      retry.hidden = p.status !== "error";
      changeErr.textContent = changeErrorText();
      if (p.status === "loading") {
        productsBox.replaceChildren(h("p", { text: "loading" }));
      } else if (p.status === "error") {
        productsBox.replaceChildren(h("p", { text: `error: ${p.message}` }));
      } else {
        const s = shown();
        productsBox.replaceChildren(h("ul", {}, ...p.value.map((item) => productItem(item, s))));
      }
    };

    const load = (): void => {
      const my = ++req;
      products = { status: "loading" };
      render();
      fetchProducts(aisle).then(
        (items) => {
          if (!live() || my !== req) return;
          products = ok(items);
          render();
        },
        (e: unknown) => {
          if (!live() || my !== req) return;
          products = { status: "error", message: errorText(e) };
          render();
        },
      );
    };

    const choose = (a: Aisle): void => {
      if (a === aisle) return;
      aisle = a;
      load();
    };

    const el = h("section", {}, aisleRow, productsBox, retry, changeErr);
    load();
    return { el, render };
  };

  // ----- the orders page (discarded when left) -----

  const ordersPage = (): Page => {
    const gen = pageGen;
    const live = (): boolean => gen === pageGen;
    let list: Loadable<Order[]> = { status: "loading" };
    let selected: number | null = null;
    let detail: Loadable<Line[]> = { status: "loading" };
    let detailReq = 0;
    let cancelErr: ({ id: number; message: string } & Stamp) | null = null;
    let reorderErr: ({ id: number; message: string } & Stamp) | null = null;

    const listBox = h("div", { testid: "orders" });
    listBox.setAttribute("aria-live", "polite");
    const detailBox = h("div", { testid: "order-detail" });
    detailBox.setAttribute("aria-live", "polite");
    const changeErr = h("p", { testid: "change-error" });

    const render = (): void => {
      changeErr.textContent = changeErrorText();
      const l = list;
      if (l.status === "loading") {
        listBox.replaceChildren(h("p", { text: "loading orders" }));
      } else if (l.status === "error") {
        listBox.replaceChildren(h("p", { text: `orders error: ${l.message}` }));
      } else {
        listBox.replaceChildren(
          h("ul", {}, ...l.value.map((o) => h("li", {}, orderButton(o)))),
        );
      }
      detailBox.replaceChildren(...detailNodes());
    };

    const orderButton = (o: Order): HTMLButtonElement => {
      const b = h("button", {
        testid: "order",
        text: `#${o.id} · ${o.items} items · ${usd(o.total)} · ${o.status}`,
        onClick: () => select(o.id),
      });
      b.setAttribute("aria-pressed", String(selected === o.id));
      return b;
    };

    const detailNodes = (): Node[] => {
      if (selected === null) return [h("p", { text: "select an order" })];
      const id = selected;
      const order = list.status === "ok" ? list.value.find((o) => o.id === id) : undefined;
      const nodes: Node[] = [h("p", { text: `order #${id}${order ? ` · ${order.status}` : ""}` })];
      const d = detail;
      if (d.status === "loading") {
        nodes.push(h("p", { text: "loading order" }));
      } else if (d.status === "error") {
        nodes.push(h("p", { text: `order error: ${d.message}` }));
      } else {
        const lines = d.value;
        nodes.push(
          h("ul", {}, ...lines.map((l) => h("li", {}, h("span", { testid: "order-line", text: `${l.name} × ${l.qty}` })))),
        );
        const reorderBtn = button("reorder", "reorder", () => reorderSelected(id, lines));
        reorderBtn.disabled = blocked();
        nodes.push(reorderBtn);
      }
      if (order && order.status === "placed") {
        nodes.push(button("cancel", "cancel", () => cancelNow(id)));
      }
      if (cancelErr && cancelErr.id === id) nodes.push(h("p", { text: `cancel error: ${cancelErr.message}` }));
      if (reorderErr && reorderErr.id === id) nodes.push(h("p", { text: `reorder error: ${reorderErr.message}` }));
      return nodes;
    };

    const select = (id: number): void => {
      if (selected === id) return;
      selected = id;
      cancelErr = null;
      reorderErr = null;
      const my = ++detailReq;
      detail = { status: "loading" };
      render();
      fetchOrder(id).then(
        (d) => {
          if (!live() || my !== detailReq) return;
          detail = ok(d.lines);
          render();
        },
        (e: unknown) => {
          if (!live() || my !== detailReq) return;
          detail = { status: "error", message: errorText(e) };
          render();
        },
      );
    };

    const cancelNow = (id: number): void => {
      const o = list.status === "ok" ? list.value.find((x) => x.id === id) : undefined;
      if (!o || o.status !== "placed") return;
      const sentAt = tick();
      o.status = "cancelled";
      render();
      cancelOrder(id).then(
        () => {
          if (!live()) return;
          o.status = "cancelled";
          if (cancelErr && cancelErr.id === id && sentAt > cancelErr.at) cancelErr = null;
          render();
        },
        (e: unknown) => {
          if (!live()) return;
          o.status = "placed";
          cancelErr = { id, message: errorText(e), at: tick() };
          render();
        },
      );
    };

    const reorderSelected = (id: number, lines: Line[]): void => {
      reorderNow(
        id,
        lines,
        (message) => {
          if (live()) reorderErr = { id, message, at: tick() };
        },
        (sentAt) => {
          if (live() && reorderErr && reorderErr.id === id && sentAt > reorderErr.at) reorderErr = null;
        },
      );
    };

    const el = h("section", {}, listBox, detailBox, changeErr);
    fetchOrders().then(
      (orders) => {
        if (!live()) return;
        list = ok(orders.map((o) => ({ ...o })));
        render();
      },
      (e: unknown) => {
        if (!live()) return;
        list = { status: "error", message: errorText(e) };
        render();
      },
    );
    return { el, render };
  };

  // ----- switching pages -----

  let currentName: PageName | null = null;
  let current: Page = cartPage;

  const show = (name: PageName): void => {
    if (name === currentName) return;
    pageGen++;
    currentName = name;
    current = name === "shop" ? shopPage() : name === "orders" ? ordersPage() : cartPage;
    main.replaceChildren(current.el);
    current.render();
    renderHeader();
  };

  const refresh = (): void => {
    renderHeader();
    current.render();
  };

  show("shop");
  loadCart();
  return root;
}

function button(text: string, testid: string, onClick: () => void): HTMLButtonElement {
  return h("button", { text, testid, onClick });
}

export default function mount(root: HTMLElement): void {
  root.replaceChildren(createApp());
}
