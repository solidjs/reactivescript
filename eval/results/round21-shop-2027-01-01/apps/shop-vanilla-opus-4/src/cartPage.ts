import type { Line } from "./api.js";
import type { CartStore } from "./cart";
import { alertBox, button, el, keyedRows, setChildren, setText, usd } from "./dom";
import type { Page } from "./main";

/** Made once and kept: unlike the other pages, leaving the cart page does not discard it. */
export function cartPage(cart: CartStore): Page {
  const node = el("section");

  const loading = el("p", undefined, "loading cart");
  const loadError = alertBox();
  const retry = button("retry-cart", "retry", () => void cart.load());

  const empty = el("p", "empty", "your cart is empty");
  const ul = el("ul");
  const rows = keyedRows<Line, string>(l => l.sku, () => {
    let line: Line;
    const li = el("li");
    const text = el("span", "line");
    const minus = button("minus", "−", () => cart.setQuantity(line, line.qty - 1));
    const plus = button("plus", "+", () => cart.setQuantity(line, line.qty + 1));
    const remove = button("remove", "remove", () => cart.setQuantity(line, 0));
    li.append(text, minus, plus, remove);
    return {
      node: li,
      update(l) {
        line = l;
        setText(text, `${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`);
        minus.setAttribute("aria-label", `one less ${l.name}`);
        plus.setAttribute("aria-label", `one more ${l.name}`);
        remove.setAttribute("aria-label", `remove ${l.name}`);
        for (const b of [minus, plus, remove]) b.disabled = !cart.editable;
      },
    };
  });

  const promoRow = el("div");
  promoRow.className = "bar";
  const promo = el("span", "promo");
  const removePromo = button("remove-promo", "remove promo", () => cart.removePromo());
  const form = el("form");
  form.className = "bar";
  const input = el("input", "promo-input");
  input.type = "text";
  input.autocomplete = "off";
  input.placeholder = "promo code";
  input.setAttribute("aria-label", "promo code");
  const apply = button("apply", "apply");
  apply.type = "submit";
  form.append(input, apply);
  form.addEventListener("submit", event => {
    event.preventDefault();
    const code = input.value.trim();
    if (!code) return;
    cart.applyPromo(code, () => {
      if (input.value.trim() === code) input.value = "";
    });
  });
  const promoError = alertBox("promo-error");

  const totals = el("div");
  totals.className = "totals";
  const subtotal = el("p", "subtotal");
  const discount = el("p", "discount");
  const delivery = el("p", "delivery");
  const total = el("p", "total");

  const place = button("place-order", "place order", () => void cart.placeOrder());
  const orderStatus = el("p", "order-status");
  orderStatus.setAttribute("role", "status");
  const orderError = alertBox("order-error");

  function update(): void {
    const shown = cart.shown;
    if (!shown) {
      setChildren(node, cart.loadError === null ? [loading] : [setText(loadError, `cart error: ${cart.loadError}`), retry]);
      return;
    }

    setChildren(ul, rows(shown.lines));

    setText(promo, shown.applying !== null ? `applying ${shown.applying}…` : shown.promo !== null ? `promo ${shown.promo}` : "no promo");
    setChildren(promoRow, [promo, shown.applying === null && shown.promo !== null ? removePromo : null]);
    removePromo.disabled = apply.disabled = !cart.editable;

    const t = shown.totals;
    setText(subtotal, `subtotal ${t ? usd(t.subtotal) : "updating…"}`);
    setText(discount, `discount ${t ? `-${usd(t.discount)}` : "updating…"}`);
    setText(delivery, `delivery ${t ? usd(t.delivery) : "updating…"}`);
    setText(total, `total ${t ? usd(t.total) : "updating…"}`);
    setChildren(totals, [subtotal, shown.promo !== null ? discount : null, delivery, total]);

    place.disabled = !cart.canPlaceOrder;
    const status = cart.placing ? "placing order…" : cart.placed ? `order #${cart.placed.id} placed · ${usd(cart.placed.total)}` : null;

    setChildren(node, [
      shown.lines.length ? ul : empty,
      promoRow,
      form,
      cart.promoError === null ? null : setText(promoError, `promo error: ${cart.promoError}`),
      totals,
      place,
      status === null ? null : setText(orderStatus, status),
      cart.orderError === null ? null : setText(orderError, `order error: ${cart.orderError}`),
    ]);
  }

  update();
  return { node, update };
}
