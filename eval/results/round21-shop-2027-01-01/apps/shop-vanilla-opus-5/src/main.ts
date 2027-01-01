import { cancelOrder, fetchOrder, fetchOrders, fetchProducts } from "./api.js";
import type { Aisle, Line, Order, Product } from "./api.js";
import { CartStore, messageOf } from "./cart.js";
import type { Failure } from "./cart.js";
import { h, patch } from "./dom.js";
import type { Node } from "./dom.js";
import { css } from "./style.js";

type Loaded<T> = { status: "loading" } | { status: "ready"; value: T } | { status: "error"; message: string };
/** one request's progress; a page that asks again makes a new one, so a late answer to the old one goes nowhere */
type Request<T> = { now: Loaded<T> };

type PageName = "shop" | "cart" | "orders";
type ShopPage = { aisle: Aisle; products: Request<Product[]> };
type OrdersPage = {
  list: Request<Order[]>;
  selected: { id: number; lines: Request<Line[]> } | null;
  cancelError: Failure | null;
  reorderError: Failure | null;
};

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];
const PAGES: PageName[] = ["shop", "cart", "orders"];
const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const button = (id: string, text: string, onClick: () => void, disabled = false, label?: string) =>
  h("button", { id, onClick, disabled, attrs: label ? { "aria-label": label } : undefined }, text);
const alert = (id: string, text: string) => h("p", { id, attrs: { role: "alert", class: "error" } }, text);

export default function mount(root: HTMLElement): void {
  let page: PageName = "shop";
  let shop: ShopPage | null = null;
  let orders: OrdersPage | null = null;
  /** orders cancelled here, the server's answer still awaited or not: a list asked earlier may not know it yet */
  const cancelled = new Set<number>();
  const cart = new CartStore(render, refreshOrders);

  function ask<T>(answer: Promise<T>): Request<T> {
    const request: Request<T> = { now: { status: "loading" } };
    answer.then(
      value => { request.now = { status: "ready", value }; render(); },
      e => { request.now = { status: "error", message: messageOf(e) }; render(); },
    );
    return request;
  }

  // Pages

  const openShop = (aisle: Aisle): ShopPage => ({ aisle, products: ask(fetchProducts(aisle)) });
  const openOrders = (): OrdersPage => ({ list: ask(fetchOrders()), selected: null, cancelError: null, reorderError: null });

  function go(to: PageName): void {
    if (to === page) return;
    page = to;
    shop = to === "shop" ? openShop("fruit") : null;
    orders = to === "orders" ? openOrders() : null;
    render();
  }

  // Shop

  function chooseAisle(aisle: Aisle): void {
    if (!shop || shop.aisle === aisle) return;
    shop = openShop(aisle);
    render();
  }

  function shopPage({ aisle, products }: ShopPage): Node[] {
    return [
      h("div", { key: "aisles", attrs: { class: "row", role: "group", "aria-label": "aisles" } }, AISLES.map(a =>
        h("button", { id: `aisle-${a}`, onClick: () => chooseAisle(a), attrs: { "aria-pressed": String(a === aisle) } }, a))),
      h("div", { id: "products" }, productList(aisle, products.now)),
    ];
  }

  function productList(aisle: Aisle, list: Loaded<Product[]>): Node[] {
    if (list.status === "loading") return [h("p", { key: "loading" }, "loading")];
    if (list.status === "error") return [
      h("p", { key: "error", attrs: { role: "alert", class: "error" } }, `error: ${list.message}`),
      button("retry", "retry", () => { shop = openShop(aisle); render(); }),
    ];
    return [h("ul", { key: "list" }, list.value.map(p => {
      const qty = cart.qtyOf(p.sku);
      const text = `${p.name} · ${usd(p.price)} · ${p.stock} left${qty ? ` · in cart: ${qty}` : ""}`;
      return h("li", { key: p.sku }, [
        h("span", { id: "product" }, text),
        button("add", "add", () => { if (cart.qtyOf(p.sku) < p.stock) cart.step(p, 1); },
          !cart.canChange || qty >= p.stock, `add ${p.name}`),
      ]);
    }))];
  }

  // Cart

  function cartPage(): Node[] {
    if (cart.load.status === "error") return [
      h("p", { key: "error", attrs: { role: "alert", class: "error" } }, `cart error: ${cart.load.message}`),
      button("retry-cart", "retry", () => cart.open()),
    ];
    const shown = cart.shown;
    if (!shown) return [h("p", { key: "loading" }, "loading cart")];
    const { lines, promo, applying, amounts } = shown;
    const off = !cart.canChange;
    const amount = (name: "subtotal" | "discount" | "delivery" | "total") =>
      h("p", { id: name }, `${name} ${amounts ? `${name === "discount" ? "-" : ""}${usd(amounts[name])}` : "updating…"}`);
    return [
      lines.length
        ? h("ul", { key: "lines" }, lines.map(l => h("li", { key: l.sku }, [
          h("span", { id: "line" }, `${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`),
          button("minus", "−", () => cart.step(l, -1), off, `one fewer ${l.name}`),
          button("plus", "+", () => cart.step(l, 1), off, `one more ${l.name}`),
          button("remove", "remove", () => cart.set(l, 0), off, `remove ${l.name}`),
        ])))
        : h("p", { id: "empty" }, "your cart is empty"),
      h("div", { key: "promo", attrs: { class: "row" } }, [
        h("input", {
          id: "promo-input", value: cart.promoInput,
          attrs: { type: "text", "aria-label": "promo code", placeholder: "promo code", autocomplete: "off" },
          onInput: v => { cart.promoInput = v; }, onEnter: () => cart.apply(),
        }),
        button("apply", "apply", () => cart.apply(), off),
      ]),
      h("div", { key: "promo-state", attrs: { class: "row" } }, [
        h("span", { id: "promo" }, applying !== null ? `applying ${applying}…` : promo !== null ? `promo ${promo}` : "no promo"),
        applying === null && promo !== null && button("remove-promo", "remove promo", () => cart.removePromo(), off),
      ]),
      cart.promoError && alert("promo-error", `promo error: ${cart.promoError.message}`),
      h("div", { key: "totals", attrs: { class: "totals" } }, [
        amount("subtotal"), promo !== null && amount("discount"), amount("delivery"), amount("total"),
      ]),
      button("place-order", "place order", () => cart.placeOrder(), !cart.canOrder),
      (cart.placing || cart.placed) && h("p", { id: "order-status", attrs: { role: "status" } },
        cart.placed ? `order #${cart.placed.id} placed · ${usd(cart.placed.total)}` : "placing order…"),
      cart.orderError !== null && alert("order-error", `order error: ${cart.orderError}`),
    ].filter((n): n is Node => !!n);
  }

  // Orders

  /** an order was placed: an open list, asked before that, may lack it */
  function refreshOrders(): void {
    const open = orders;
    if (!open) return;
    const shown = open.list, fresh = ask(fetchOrders());
    if (shown.now.status !== "ready") { open.list = fresh; return; }
    // Keep the list on screen until the new one is here, and for good if it fails.
    open.list = { get now() { return fresh.now.status === "ready" ? fresh.now : shown.now; } };
  }

  function select(id: number): void {
    if (!orders) return;
    const was = orders.selected;
    if (was?.id === id && was.lines.now.status !== "error") return;
    orders.selected = { id, lines: ask(fetchOrder(id).then(o => o.lines)) };
    if (was?.id !== id) orders.cancelError = orders.reorderError = null;
    render();
  }

  /** a cancel or reorder was answered: errors from before it was made go */
  function answered(seq: number): void {
    if (!orders) return;
    if (orders.cancelError && seq >= orders.cancelError.seq) orders.cancelError = null;
    if (orders.reorderError && seq >= orders.reorderError.seq) orders.reorderError = null;
  }

  function cancel(id: number): void {
    if (cancelled.has(id)) return;
    const seq = cart.nextSeq();
    cancelled.add(id);
    render();
    cancelOrder(id).then(
      () => { answered(seq); render(); },
      e => {
        cancelled.delete(id);
        answered(seq);
        if (orders?.selected?.id === id) orders.cancelError = cart.failure(e);
        render();
      },
    );
  }

  function orderAgain(id: number, lines: Line[]): void {
    cart.reorder(id, lines, answered, (seq, e) => {
      answered(seq);
      if (orders?.selected?.id === id) orders.reorderError = cart.failure(e);
    });
  }

  const statusOf = (o: Order) => (cancelled.has(o.id) ? "cancelled" : o.status);

  function ordersPage(open: OrdersPage): Node[] {
    const list = open.list.now;
    return [
      h("div", { id: "orders" }, [
        list.status === "loading" && h("p", { key: "loading" }, "loading orders"),
        list.status === "error" && h("p", { key: "error", attrs: { role: "alert", class: "error" } }, `orders error: ${list.message}`),
        list.status === "ready" && h("ul", { key: "list" }, list.value.map(o => h("li", { key: String(o.id) }, [
          h("button", { id: "order", onClick: () => select(o.id), attrs: { "aria-pressed": String(o.id === open.selected?.id) } },
            `#${o.id} · ${o.items} items · ${usd(o.total)} · ${statusOf(o)}`),
        ]))),
      ]),
      h("section", { id: "order-detail", attrs: { "aria-label": "order detail" } }, orderDetail(open)),
    ];
  }

  function orderDetail({ list, selected, cancelError, reorderError }: OrdersPage): (Node | null | false)[] {
    const order = selected && list.now.status === "ready" && list.now.value.find(o => o.id === selected.id);
    if (!selected || !order) return [h("p", { key: "none" }, "select an order")];
    const { id } = selected, lines = selected.lines.now, status = statusOf(order);
    return [
      h("h2", { key: "title" }, `order #${id}`),
      h("p", { key: "status" }, status),
      lines.status === "loading" && h("p", { key: "loading" }, "loading order"),
      lines.status === "error" && h("p", { key: "error", attrs: { role: "alert", class: "error" } }, `order error: ${lines.message}`),
      lines.status === "ready" && h("ul", { key: "lines" }, lines.value.map(l =>
        h("li", { id: "order-line", key: l.sku }, `${l.name} × ${l.qty}`))),
      h("div", { key: "actions", attrs: { class: "row" } }, [
        status === "placed" && button("cancel", "cancel", () => cancel(id)),
        lines.status === "ready" && button("reorder", "order again", () => orderAgain(id, lines.value), !cart.canChange),
      ]),
      cancelError && h("p", { key: "cancel-error", attrs: { role: "alert", class: "error" } }, `cancel error: ${cancelError.message}`),
      reorderError && h("p", { key: "reorder-error", attrs: { role: "alert", class: "error" } }, `reorder error: ${reorderError.message}`),
    ];
  }

  // The whole app

  function render(): void {
    const count = cart.shown?.lines.reduce((n, l) => n + l.qty, 0);
    patch(root, [
      h("style", { key: "style" }, css),
      h("header", {}, [
        h("nav", { attrs: { class: "row" } }, PAGES.map(p =>
          h("button", { id: `tab-${p}`, onClick: () => go(p), attrs: p === page ? { "aria-current": "page" } : {} }, p))),
        h("span", { id: "cart-count" }, count === undefined ? "cart" : `cart (${count})`),
      ]),
      ...(cart.changeError ? [alert("change-error", `change error: ${cart.changeError.message}`)] : []),
      h("main", { key: page }, shop ? shopPage(shop) : orders ? ordersPage(orders) : cartPage()),
    ]);
  }

  shop = openShop("fruit");
  cart.open();
}
