import * as api from "./api.js";
import type { Aisle, Cart, Line, Order, Product } from "./api.js";
import { EMPTY_CART, quantityOf, shownCart, type Change } from "./cart.js";
import { h, patchChildren, type VNode } from "./dom.js";
import { CSS } from "./styles.js";

type Load<T> = { state: "loading" } | { state: "failed"; message: string } | { state: "ready"; value: T };
// A page is a fresh object each time it opens; an answer for a page that is no longer open finds `page` changed.
type ShopPage = { name: "shop"; aisle: Aisle; products: Load<Product[]>; ask: number };
type CartPage = { name: "cart" };
type OrdersPage = {
  name: "orders"; orders: Load<Order[]>; ask: number;
  selected: number | null; lines: Load<Line[]>; linesAsk: number;
  cancelError: string | null; reorderError: string | null;
};
type Page = ShopPage | CartPage | OrdersPage;

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];
const LOADING = { state: "loading" } as const;
const usd = (cents: number): string => `$${(cents / 100).toFixed(2)}`;
const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const failed = (e: unknown) => ({ state: "failed", message: messageOf(e) }) as const;

export default function mount(root: HTMLElement): void {
  let page: Page;
  let cart: Load<Cart> = LOADING; // the server's last answer
  let waiting: Change[] = []; // changes it hasn't answered, in the order they were made
  let placing = false;
  let placed: { id: number; total: number } | null = null;
  // Each error is cleared by the next change of its kind when it is made. So an older change accepted later leaves it.
  let changeError: string | null = null;
  let promoError: string | null = null;
  let orderError: string | null = null;
  let promoInput = "";
  // Cancels outlive the orders page: a list asked before the server handled one still says `placed`.
  const cancelled = new Set<number>();

  // ---- The cart ----

  const canChange = (): boolean => cart.state === "ready" && !placing;

  function loadCart(): void {
    cart = LOADING;
    render();
    api.fetchCart().then(
      value => { cart = { state: "ready", value }; render(); },
      e => { cart = failed(e); render(); },
    );
  }

  function change(c: Change, call: () => Promise<Cart>, accepted: () => void, declined: (message: string) => void): void {
    waiting = [...waiting, c];
    render();
    const answered = () => { waiting = waiting.filter(w => w !== c); };
    call().then(
      value => { answered(); cart = { state: "ready", value }; accepted(); render(); },
      e => { answered(); declined(messageOf(e)); render(); },
    );
  }

  function setQuantity(item: Omit<Line, "qty">, qty: number): void {
    if (!canChange()) return;
    changeError = null;
    change({ kind: "quantity", item, qty }, () => api.setQuantity(item.sku, qty), () => {}, m => { changeError = m; });
  }

  function applyPromo(): void {
    const code = promoInput.trim();
    if (!canChange() || !code) return;
    promoError = null;
    change({ kind: "apply", code }, () => api.applyPromo(code),
      () => { if (promoInput.trim() === code) promoInput = ""; },
      m => { promoError = m; });
  }

  function removePromo(): void {
    if (!canChange()) return;
    promoError = null;
    change({ kind: "remove-promo" }, () => api.removePromo(), () => {}, m => { promoError = m; });
  }

  function placeOrder(): void {
    if (!canChange() || waiting.length) return;
    placing = true;
    placed = null;
    orderError = null;
    render();
    api.placeOrder().then(
      order => {
        placing = false;
        placed = order;
        cart = { state: "ready", value: EMPTY_CART };
        if (page.name === "orders") loadOrders(page); // the list on screen lacks the new order
        render();
      },
      e => { placing = false; orderError = messageOf(e); render(); },
    );
  }

  // ---- The pages ----

  function open(name: Page["name"]): void {
    if (name === "shop") {
      const shop: ShopPage = { name, aisle: "fruit", products: LOADING, ask: 0 };
      page = shop;
      loadProducts(shop);
    } else if (name === "orders") {
      const orders: OrdersPage = {
        name, orders: LOADING, ask: 0, selected: null, lines: LOADING, linesAsk: 0, cancelError: null, reorderError: null,
      };
      page = orders;
      loadOrders(orders);
    } else {
      page = { name };
    }
    render();
  }

  function loadProducts(shop: ShopPage): void {
    const ask = ++shop.ask;
    shop.products = LOADING;
    const answer = (products: Load<Product[]>) => {
      if (shop !== page || ask !== shop.ask) return;
      shop.products = products;
      render();
    };
    api.fetchProducts(shop.aisle).then(value => answer({ state: "ready", value }), e => answer(failed(e)));
  }

  /** Asks for the list; one already on screen stays until the new one is here, or if that fails. */
  function loadOrders(p: OrdersPage): void {
    const ask = ++p.ask;
    const answer = (orders: Load<Order[]>) => {
      if (p !== page || ask !== p.ask || (orders.state === "failed" && p.orders.state === "ready")) return;
      p.orders = orders;
      render();
    };
    api.fetchOrders().then(value => answer({ state: "ready", value }), e => answer(failed(e)));
  }

  function selectOrder(p: OrdersPage, id: number): void {
    if (p.selected === id && p.lines.state !== "failed") return;
    if (p.selected !== id) p.cancelError = p.reorderError = null;
    p.selected = id;
    p.lines = LOADING;
    const ask = ++p.linesAsk;
    const answer = (lines: Load<Line[]>) => {
      if (p !== page || ask !== p.linesAsk) return;
      p.lines = lines;
      render();
    };
    render();
    api.fetchOrder(id).then(o => answer({ state: "ready", value: o.lines }), e => answer(failed(e)));
  }

  /** Runs `show` if order `id` is the one on screen: an error never shows beside another order. */
  function beside(id: number, show: (p: OrdersPage) => void): void {
    if (page.name === "orders" && page.selected === id) show(page);
  }

  function cancelOrder(p: OrdersPage, id: number): void {
    if (cancelled.has(id)) return;
    p.cancelError = p.reorderError = null;
    cancelled.add(id);
    render();
    api.cancelOrder(id).then(
      () => {}, // it stays cancelled
      e => {
        cancelled.delete(id);
        beside(id, now => { now.cancelError = messageOf(e); });
        render();
      },
    );
  }

  function reorder(p: OrdersPage, id: number, lines: Line[]): void {
    if (!canChange()) return;
    p.cancelError = p.reorderError = null;
    change({ kind: "reorder", lines }, () => api.reorder(id), () => {}, m => beside(id, now => { now.reorderError = m; }));
  }

  // ---- What is on screen ----

  const shown = () => (cart.state === "ready" ? shownCart(cart.value, waiting) : null);
  const button = (id: string, text: string, onClick: () => void, disabled = false, label?: string): VNode =>
    h("button", { id, text, onClick, disabled, attrs: label ? { "aria-label": label } : {} });
  const choice = (id: string, text: string, on: boolean, onClick: () => void): VNode =>
    h("button", { id, text, onClick, attrs: { "aria-pressed": String(on) } });
  const error = (id: string, label: string, message: string | null): VNode | null =>
    message === null ? null : h("p", { id, class: "error", text: `${label}: ${message}`, attrs: { role: "alert" } });
  const note = (text: string): VNode => h("p", { key: "note", text });

  function render(): void {
    const count = shown()?.lines.reduce((n, l) => n + l.qty, 0);
    const tab = (name: Page["name"]) => choice(`tab-${name}`, name, page.name === name, () => { if (page.name !== name) open(name); });
    patchChildren(root, [
      h("header", {},
        h("nav", {}, tab("shop"), tab("cart"), tab("orders")),
        h("span", { id: "cart-count", text: count === undefined ? "cart" : `cart (${count})`, attrs: { role: "status" } })),
      ...[error("change-error", "change error", changeError)].filter(e => e !== null),
      h("main", { key: page.name }, ...(page.name === "shop" ? shopView(page) : page.name === "cart" ? cartView() : ordersView(page))),
    ]);
  }

  function shopView(p: ShopPage): VNode[] {
    const lines = shown()?.lines ?? [];
    const choose = (aisle: Aisle) => {
      if (p.aisle === aisle) return;
      p.aisle = aisle;
      loadProducts(p);
      render();
    };
    const row = (item: Product): VNode => {
      const qty = quantityOf(lines, item.sku);
      const text = `${item.name} · ${usd(item.price)} · ${item.stock} left${qty ? ` · in cart: ${qty}` : ""}`;
      return h("li", { key: item.sku },
        h("span", { id: "product", text }),
        button("add", "add", () => setQuantity(item, qty + 1), !canChange() || qty >= item.stock, `add ${item.name}`));
    };
    const { products } = p;
    return [
      h("div", { class: "aisles" }, AISLES.map(a => choice(`aisle-${a}`, a, p.aisle === a, () => choose(a)))),
      h("section", { id: "products" },
        products.state === "loading" ? note("loading")
        : products.state === "failed" ? [
            error("products-error", "error", products.message),
            button("retry", "retry", () => { loadProducts(p); render(); }),
          ]
        : h("ul", {}, products.value.map(row))),
    ];
  }

  function cartView(): VNode[] {
    const now = shown();
    const locked = !canChange();
    const line = (l: Line): VNode => h("li", { key: l.sku },
      h("span", { id: "line", text: `${l.name} × ${l.qty} · ${usd(l.price * l.qty)}` }),
      button("minus", "−", () => setQuantity(l, l.qty - 1), locked, `one less ${l.name}`),
      button("plus", "+", () => setQuantity(l, l.qty + 1), locked, `one more ${l.name}`),
      button("remove", "remove", () => setQuantity(l, 0), locked, `remove ${l.name}`));

    const contents = (): (VNode | null)[] => {
      if (cart.state === "loading") return [note("loading cart")];
      if (cart.state === "failed") return [error("cart-error", "cart error", cart.message), button("retry-cart", "retry", loadCart)];
      const { lines, promo, applying } = now!;
      const server = cart.value;
      const amount = (id: "subtotal" | "discount" | "delivery" | "total", sign = "") =>
        h("p", { id, text: `${id} ${waiting.length ? "updating…" : sign + usd(server[id])}` });
      return [
        lines.length ? h("ul", {}, lines.map(line)) : h("p", { id: "empty", text: "your cart is empty" }),
        h("section", { class: "totals" },
          amount("subtotal"), promo !== null && amount("discount", "-"), amount("delivery"), amount("total")),
        h("div", { class: "promo" },
          h("span", { id: "promo", text: applying !== null ? `applying ${applying}…` : promo !== null ? `promo ${promo}` : "no promo" }),
          applying === null && promo !== null && button("remove-promo", "remove promo", removePromo, locked)),
      ];
    };

    const status = placing ? "placing order…" : placed ? `order #${placed.id} placed · ${usd(placed.total)}` : "";
    return [
      h("section", { class: "contents" }, contents()),
      h("div", { class: "promo-entry" },
        h("input", {
          id: "promo-input", value: promoInput, onInput: v => { promoInput = v; }, onEnter: applyPromo,
          attrs: { type: "text", "aria-label": "promo code", placeholder: "promo code", autocomplete: "off" },
        }),
        button("apply", "apply", applyPromo, locked),
        error("promo-error", "promo error", promoError)),
      h("div", { class: "order" },
        button("place-order", "place order", placeOrder, locked || waiting.length > 0 || !now?.lines.length),
        h("p", { id: "order-status", text: status, attrs: { role: "status" } }),
        error("order-error", "order error", orderError)),
    ];
  }

  function ordersView(p: OrdersPage): VNode[] {
    const { orders } = p;
    const statusOf = (o: Order) => (cancelled.has(o.id) ? "cancelled" : o.status);
    const row = (o: Order): VNode => h("li", { key: o.id },
      choice("order", `#${o.id} · ${o.items} items · ${usd(o.total)} · ${statusOf(o)}`, p.selected === o.id, () => selectOrder(p, o.id)));
    const selected = orders.state === "ready" ? orders.value.find(o => o.id === p.selected) : undefined;
    return [
      h("section", { id: "orders" },
        orders.state === "loading" ? note("loading orders")
        : orders.state === "failed" ? error("orders-error", "orders error", orders.message)
        : orders.value.length ? h("ul", {}, orders.value.map(row)) : note("no orders yet")),
      h("section", { id: "order-detail" }, selected ? detail(p, selected.id, statusOf(selected)) : note("select an order")),
    ];
  }

  function detail(p: OrdersPage, id: number, status: Order["status"]): (VNode | null | false)[] {
    const { lines } = p;
    return [
      h("h2", { text: `order #${id}` }),
      h("p", { key: "status", text: status }),
      lines.state === "loading" ? note("loading order")
      : lines.state === "failed" ? error("lines-error", "order error", lines.message)
      : h("ul", {}, lines.value.map(l => h("li", { key: l.sku, id: "order-line", text: `${l.name} × ${l.qty}` }))),
      status === "placed" && h("button", { id: "cancel", key: `cancel-${id}`, text: "cancel", onClick: () => cancelOrder(p, id) }),
      lines.state === "ready" && h("button", {
        id: "reorder", key: `reorder-${id}`, text: "reorder", disabled: !canChange(), onClick: () => reorder(p, id, lines.value),
      }),
      error("cancel-error", "cancel error", p.cancelError),
      error("reorder-error", "reorder error", p.reorderError),
    ];
  }

  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);
  open("shop");
  loadCart();
}
