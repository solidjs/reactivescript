// The cart page. The cart, its promo and the order status belong to the app, so they survive leaving this page.
import { el, usd } from "./dom";
import type { Line } from "./api.js";
import type { Page, Store } from "./store";

export function cartPage(store: Store): Page {
  const state = el("div", { test: "cart-state" });
  const retry = el("button", { test: "retry-cart", click: () => store.retryCart() }, "retry");
  const body = el("div");

  const changeErr = el("div", { test: "change-error" });
  const lines = el("ul");
  const empty = el("p", { test: "empty" }, "your cart is empty");
  const subtotal = el("div", { test: "subtotal" });
  const discount = el("div", { test: "discount" });
  /** holds the discount line only while a promo is applied */
  const discountSlot = el("div");
  const delivery = el("div", { test: "delivery" });
  const total = el("div", { test: "total" });

  const promoText = el("span", { test: "promo" });
  const removePromo = el("button", { test: "remove-promo", click: () => store.removeCode() }, "remove");
  const promoError = el("div", { test: "promo-error" });
  const input = el("input", {
    test: "promo-input",
    value: store.promoInput,
    input: () => {
      store.promoInput = input.value;
    },
  });
  const apply = el("button", { test: "apply", click: () => store.applyCode(input.value) }, "apply");

  const placeOrder = el("button", { test: "place-order", click: () => store.order() }, "place order");
  const orderStatus = el("div", { test: "order-status" });
  const orderError = el("div", { test: "order-error" });

  body.append(
    changeErr,
    lines,
    empty,
    subtotal,
    discountSlot,
    delivery,
    total,
    el("div", {}, promoText, " ", removePromo),
    promoError,
    el("div", {}, input, " ", apply),
    el("div", {}, placeOrder),
    orderStatus,
    orderError,
  );
  const root = el("section", {}, state, body);

  function lineRow(l: Line, locked: boolean): HTMLElement {
    return el(
      "li",
      {},
      el("span", { test: "line" }, `${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`),
      " ",
      el("button", { test: "minus", disabled: locked, click: () => store.change(l, store.shownQty(l.sku) - 1) }, "minus"),
      " ",
      el("button", { test: "plus", disabled: locked, click: () => store.change(l, store.shownQty(l.sku) + 1) }, "plus"),
      " ",
      el("button", { test: "remove", disabled: locked, click: () => store.change(l, 0) }, "remove"),
    );
  }

  function render(): void {
    const c = store.server;
    body.hidden = c === null;
    state.hidden = c !== null;
    if (c === null) {
      if (store.loadError !== null) state.replaceChildren(`cart error: ${store.loadError}`, " ", retry);
      else state.textContent = "loading cart";
      return;
    }

    const locked = store.locked;
    const pending = store.busy;
    const shown = store.shownLines();
    const promo = store.shownPromo();

    changeErr.textContent = store.changeError ?? "";
    lines.replaceChildren(...shown.map(l => lineRow(l, locked)));
    empty.hidden = shown.length > 0;

    subtotal.textContent = pending ? "subtotal updating…" : `subtotal ${usd(c.subtotal)}`;
    discount.textContent = pending ? "discount updating…" : `discount -${usd(c.discount)}`;
    discountSlot.replaceChildren(...(promo.kind === "applied" ? [discount] : []));
    delivery.textContent = pending ? "delivery updating…" : `delivery ${usd(c.delivery)}`;
    total.textContent = pending ? "total updating…" : `total ${usd(c.total)}`;

    if (promo.kind === "applying") promoText.textContent = `applying ${promo.code}…`;
    else if (promo.kind === "applied") promoText.textContent = `promo ${promo.code}`;
    else promoText.textContent = "no promo";
    removePromo.hidden = promo.kind !== "applied";
    removePromo.disabled = locked;
    promoError.textContent = store.promoError ?? "";
    if (input.value !== store.promoInput) input.value = store.promoInput;
    apply.disabled = locked;

    placeOrder.disabled = locked || pending || shown.length === 0;
    orderStatus.textContent = store.orderStatus ?? "";
    orderError.textContent = store.orderError ?? "";
  }

  const off = store.subscribe(render);
  render();
  return {
    el: root,
    destroy() {
      off();
    },
  };
}
