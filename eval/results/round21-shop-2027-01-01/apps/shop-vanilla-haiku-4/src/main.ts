import * as api from "./api.js";
import type { Aisle, Line, Order, Product } from "./api.js";
import { createStore, msgOf, usd } from "./store.js";
import type { Store } from "./store.js";

type Kid = Node | string | false | null | undefined;
type View = { el: HTMLElement; close: () => void };
type Tab = "shop" | "cart" | "orders";

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];
const TABS: Tab[] = ["shop", "cart", "orders"];

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | boolean> = {},
  kids: Kid[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === false) continue;
    node.setAttribute(name, value === true ? "" : value);
  }
  for (const kid of kids) {
    if (kid !== false && kid !== null && kid !== undefined) node.append(kid);
  }
  return node;
}

function button(label: string, testid: string, disabled: boolean, onClick: () => void): HTMLButtonElement {
  const b = h("button", { type: "button", "data-testid": testid, disabled }, [label]);
  b.addEventListener("click", () => {
    if (!b.disabled) onClick();
  });
  return b;
}

function shopView(store: Store): View {
  type Items =
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; items: Product[] };

  let aisle: Aisle = "fruit";
  let list: Items = { status: "loading" };
  let token = 0;
  let alive = true;

  const aisleNodes = AISLES.map(a => {
    const b = h("button", { type: "button", "data-testid": `aisle-${a}` }, [a]);
    b.addEventListener("click", () => choose(a));
    return { a, node: b };
  });
  const products = h("div", { "data-testid": "products" });
  const retry = button("retry", "retry", false, () => load(aisle));
  retry.hidden = true;

  function choose(a: Aisle): void {
    if (a === aisle) return;
    aisle = a;
    load(a);
  }

  function load(a: Aisle): void {
    const t = ++token;
    list = { status: "loading" };
    render();
    api.fetchProducts(a).then(
      items => {
        if (alive && t === token) {
          list = { status: "ready", items };
          render();
        }
      },
      e => {
        if (alive && t === token) {
          list = { status: "error", message: msgOf(e) };
          render();
        }
      },
    );
  }

  function productRow(p: Product): HTMLElement {
    const inCart = store.qty(p.sku);
    const text = `${p.name} · ${usd(p.price)} · ${p.stock} left${inCart ? ` · in cart: ${inCart}` : ""}`;
    return h("li", {}, [
      h("span", { "data-testid": "product" }, [text]),
      " ",
      button("add", "add", store.locked() || inCart >= p.stock, () =>
        store.changeQty(p.sku, p.name, p.price, store.qty(p.sku) + 1),
      ),
    ]);
  }

  function render(): void {
    for (const { a, node } of aisleNodes) node.setAttribute("aria-pressed", String(a === aisle));
    retry.hidden = list.status !== "error";
    if (list.status === "loading") {
      products.textContent = "loading";
    } else if (list.status === "error") {
      products.textContent = `error: ${list.message}`;
    } else {
      products.replaceChildren(h("ul", {}, list.items.map(p => productRow(p))));
    }
  }

  const el = h("section", { "data-testid": "shop-page" }, [
    h("nav", {}, aisleNodes.map(x => x.node)),
    products,
    retry,
  ]);
  const off = store.subscribe(render);
  load("fruit");
  return {
    el,
    close: () => {
      alive = false;
      off();
    },
  };
}

/** the cart page lives for the whole app: it is not discarded when the page is left */
function cartView(store: Store): HTMLElement {
  const top = h("div");
  const mid = h("div");
  const bottom = h("div");
  const input = h("input", { type: "text", "data-testid": "promo-input" });
  const apply = button("apply", "apply", false, () => {
    const code = input.value.trim();
    if (!code || store.locked()) return;
    store.applyPromo(code, () => {
      if (input.value.trim() === code) input.value = "";
    });
  });
  const form = h("div", {}, [input, " ", apply]);
  const el = h("section", { "data-testid": "cart-page" }, [top, mid, form, bottom]);

  function topNodes(): Node[] {
    const st = store.load();
    if (st.status === "loading") return [h("p", { "data-testid": "cart-status" }, ["loading cart"])];
    if (st.status === "error") {
      return [
        h("p", { "data-testid": "cart-status" }, [`cart error: ${st.message}`]),
        button("retry-cart", "retry-cart", false, () => store.loadCart()),
      ];
    }
    const lines = store.lines();
    if (lines.length === 0) return [h("p", { "data-testid": "empty" }, ["your cart is empty"])];
    const locked = store.locked();
    return [
      h(
        "ul",
        {},
        lines.map(l =>
          h("li", {}, [
            h("span", { "data-testid": "line" }, [`${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`]),
            " ",
            button("minus", "minus", locked, () => store.changeQty(l.sku, l.name, l.price, store.qty(l.sku) - 1)),
            button("plus", "plus", locked, () => store.changeQty(l.sku, l.name, l.price, store.qty(l.sku) + 1)),
            button("remove", "remove", locked, () => store.changeQty(l.sku, l.name, l.price, 0)),
          ]),
        ),
      ),
    ];
  }

  function midNodes(): Node[] {
    if (store.load().status !== "ready") return [];
    const cart = store.totals();
    if (!cart) return [];
    const pend = store.pendingCount() > 0;
    const pv = store.promoView();
    const amount = (label: string, cents: number, sign: string): string =>
      pend ? `${label} updating…` : `${label} ${sign}${usd(cents)}`;
    const nodes: Node[] = [h("p", { "data-testid": "subtotal" }, [amount("subtotal", cart.subtotal, "")])];
    if (pv.kind === "applied") {
      nodes.push(h("p", { "data-testid": "discount" }, [amount("discount", cart.discount, "-")]));
    }
    nodes.push(h("p", { "data-testid": "delivery" }, [amount("delivery", cart.delivery, "")]));
    nodes.push(h("p", { "data-testid": "total" }, [amount("total", cart.total, "")]));
    if (pv.kind === "applied") {
      nodes.push(h("p", { "data-testid": "promo" }, [`promo ${pv.code}`]));
      nodes.push(button("remove-promo", "remove-promo", store.locked(), () => store.removePromo()));
    } else if (pv.kind === "applying") {
      nodes.push(h("p", { "data-testid": "promo" }, [`applying ${pv.code}…`]));
    } else {
      nodes.push(h("p", { "data-testid": "promo" }, ["no promo"]));
    }
    const perr = store.promoError();
    if (perr !== null) nodes.push(h("p", { "data-testid": "promo-error" }, [`promo error: ${perr}`]));
    return nodes;
  }

  function bottomNodes(): Node[] {
    if (store.load().status !== "ready") return [];
    let status = "";
    const placed = store.placedOrder();
    if (store.placing()) status = "placing order…";
    else if (placed) status = `order #${placed.id} placed · ${usd(placed.total)}`;
    const nodes: Node[] = [
      button("place-order", "place-order", !store.canPlace(), () => store.placeOrder()),
      h("p", { "data-testid": "order-status" }, [status]),
    ];
    const oerr = store.orderError();
    if (oerr !== null) nodes.push(h("p", { "data-testid": "order-error" }, [`order error: ${oerr}`]));
    return nodes;
  }

  function render(): void {
    apply.disabled = store.locked();
    top.replaceChildren(...topNodes());
    mid.replaceChildren(...midNodes());
    bottom.replaceChildren(...bottomNodes());
  }

  store.subscribe(render);
  render();
  return el;
}

function ordersView(store: Store): View {
  type List =
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; orders: Order[] };
  type Detail =
    | { status: "none" }
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; lines: Line[] };
  type Err = { id: number; message: string; at: number };

  let alive = true;
  let list: List = { status: "loading" };
  let selected: number | null = null;
  let detail: Detail = { status: "none" };
  let selToken = 0;
  let cancelErr: Err | null = null;
  let reorderErr: Err | null = null;

  const ordersBox = h("div", { "data-testid": "orders" });
  const detailBox = h("div", { "data-testid": "order-detail" });

  function find(id: number): Order | undefined {
    return list.status === "ready" ? list.orders.find(o => o.id === id) : undefined;
  }

  function setStatus(id: number, status: Order["status"]): void {
    if (list.status !== "ready") return;
    list = { status: "ready", orders: list.orders.map(o => (o.id === id ? { ...o, status } : o)) };
  }

  function loadList(): void {
    list = { status: "loading" };
    render();
    api.fetchOrders().then(
      orders => {
        if (!alive) return;
        list = { status: "ready", orders };
        render();
      },
      e => {
        if (!alive) return;
        list = { status: "error", message: msgOf(e) };
        render();
      },
    );
  }

  function select(id: number): void {
    selected = id;
    cancelErr = null;
    reorderErr = null;
    detail = { status: "loading" };
    const t = ++selToken;
    render();
    api.fetchOrder(id).then(
      o => {
        if (alive && t === selToken) {
          detail = { status: "ready", lines: o.lines };
          render();
        }
      },
      e => {
        if (alive && t === selToken) {
          detail = { status: "error", message: msgOf(e) };
          render();
        }
      },
    );
  }

  function cancel(id: number): void {
    setStatus(id, "cancelled");
    render();
    const at = store.stamp();
    api.cancelOrder(id).then(
      () => {
        if (alive && cancelErr && at > cancelErr.at) {
          cancelErr = null;
          render();
        }
      },
      e => {
        if (!alive) return;
        setStatus(id, "placed");
        if (selected === id) cancelErr = { id, message: msgOf(e), at: store.stamp() };
        render();
      },
    );
  }

  function reorder(id: number, lines: Line[]): void {
    const at = store.stamp();
    store.reorder(id, lines).then(
      () => {
        if (alive && reorderErr && at > reorderErr.at) {
          reorderErr = null;
          render();
        }
      },
      e => {
        if (!alive) return;
        if (selected === id) reorderErr = { id, message: msgOf(e), at: store.stamp() };
        render();
      },
    );
  }

  function orderButton(o: Order): HTMLButtonElement {
    const b = h("button", { type: "button", "data-testid": "order", "aria-pressed": String(o.id === selected) }, [
      `#${o.id} · ${o.items} items · ${usd(o.total)} · ${o.status}`,
    ]);
    b.addEventListener("click", () => select(o.id));
    return b;
  }

  function renderDetail(): void {
    if (selected === null) {
      detailBox.textContent = "select an order";
      return;
    }
    if (detail.status === "loading") {
      detailBox.textContent = "loading order";
      return;
    }
    if (detail.status === "error") {
      detailBox.textContent = `order error: ${detail.message}`;
      return;
    }
    if (detail.status !== "ready") return;
    const id = selected;
    const lines = detail.lines;
    const o = find(id);
    const kids: Node[] = [h("p", {}, [`order #${id}${o ? ` · ${o.status}` : ""}`])];
    kids.push(h("ul", {}, lines.map(l => h("li", { "data-testid": "order-line" }, [`${l.name} × ${l.qty}`]))));
    if (o?.status === "placed") kids.push(button("cancel", "cancel", false, () => cancel(id)));
    kids.push(button("reorder", "reorder", store.locked(), () => reorder(id, lines)));
    if (cancelErr && cancelErr.id === id) kids.push(h("p", { "data-testid": "cancel-error" }, [`cancel error: ${cancelErr.message}`]));
    if (reorderErr && reorderErr.id === id) kids.push(h("p", { "data-testid": "reorder-error" }, [`reorder error: ${reorderErr.message}`]));
    detailBox.replaceChildren(...kids);
  }

  function render(): void {
    if (list.status === "loading") {
      ordersBox.textContent = "loading orders";
    } else if (list.status === "error") {
      ordersBox.textContent = `orders error: ${list.message}`;
    } else {
      ordersBox.replaceChildren(...list.orders.map(o => orderButton(o)));
    }
    renderDetail();
  }

  const el = h("section", { "data-testid": "orders-page" }, [ordersBox, detailBox]);
  const off = store.subscribe(render);
  loadList();
  return {
    el,
    close: () => {
      alive = false;
      off();
    },
  };
}

export default function mount(root: HTMLElement): void {
  const store = createStore();
  const cart = cartView(store);
  const cartCount = h("span", { "data-testid": "cart-count" });
  const changeErr = h("p", { "data-testid": "change-error" });
  const tabNodes = new Map<Tab, HTMLButtonElement>();
  const main = h("main");
  let current: Tab | null = null;
  let view: View | null = null;

  function go(tab: Tab): void {
    if (tab === current) return;
    view?.close();
    view = null;
    current = tab;
    let el: HTMLElement;
    if (tab === "shop") {
      view = shopView(store);
      el = view.el;
    } else if (tab === "orders") {
      view = ordersView(store);
      el = view.el;
    } else {
      el = cart;
    }
    main.replaceChildren(el);
    for (const t of TABS) tabNodes.get(t)?.setAttribute("aria-selected", String(t === tab));
  }

  for (const t of TABS) {
    const b = h("button", { type: "button", "data-testid": `tab-${t}` }, [t]);
    b.addEventListener("click", () => go(t));
    tabNodes.set(t, b);
  }

  function renderHeader(): void {
    const n = store.lines().reduce((sum, l) => sum + l.qty, 0);
    cartCount.textContent = store.load().status === "ready" ? `cart (${n})` : "cart";
    const ce = store.changeError();
    changeErr.textContent = ce === null ? "" : `change error: ${ce}`;
  }

  store.subscribe(renderHeader);
  root.replaceChildren(
    h("header", {}, [...TABS.map(t => tabNodes.get(t) as HTMLButtonElement), " ", cartCount]),
    changeErr,
    main,
  );
  renderHeader();
  store.loadCart();
  go("shop");
}
