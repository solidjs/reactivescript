import type { Line } from "./api.js";
import type { CartStore } from "./cart";
import { announced, button, el, keyedList, setChildren, setText, usd } from "./dom";
import type { Page } from "./main";

export function cartPage(cart: CartStore): Page {
  const node = el("section");
  const loadStatus = el("p");
  const retry = button("retry-cart", "retry", () => cart.load());

  const lines = keyedList<Line>(l => l.sku, first => {
    let line = first;
    const row = el("li");
    const text = el("span", "line");
    const minus = button("minus", "−", () => cart.changeQuantity(line, -1));
    const plus = button("plus", "+", () => cart.changeQuantity(line, 1));
    const remove = button("remove", "remove", () => cart.setQuantity(line, 0));
    minus.setAttribute("aria-label", `one fewer ${first.name}`);
    plus.setAttribute("aria-label", `one more ${first.name}`);
    remove.setAttribute("aria-label", `remove ${first.name}`);
    row.append(text, minus, plus, remove);
    return {
      node: row,
      update(l) {
        line = l;
        setText(text, `${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`);
        for (const b of [minus, plus, remove]) b.disabled = !cart.open;
      },
    };
  });
  const empty = el("p", "empty", "your cart is empty");

  const promo = el("span", "promo");
  const removePromo = button("remove-promo", "remove promo", () => cart.removePromo());
  const promoRow = el("div");
  const input = el("input", "promo-input");
  input.type = "text";
  input.autocomplete = "off";
  input.placeholder = "promo code";
  input.setAttribute("aria-label", "promo code");
  const apply = el("button", "apply", "apply");
  const form = el("form");
  form.append(input, apply);
  form.addEventListener("submit", e => {
    e.preventDefault();
    const code = input.value.trim();
    if (code) cart.applyPromo(code, () => { if (input.value.trim() === code) input.value = ""; });
  });
  const promoError = announced("promo-error", "alert");

  const subtotal = el("p", "subtotal");
  const discount = el("p", "discount");
  const delivery = el("p", "delivery");
  const total = el("p", "total");

  const place = button("place-order", "place order", () => cart.placeOrder());
  const orderStatus = announced("order-status", "status");
  const orderError = announced("order-error", "alert");

  return {
    node,
    render() {
      const view = cart.view();
      if (!view) {
        setText(loadStatus, cart.loadError === null ? "loading cart" : `cart error: ${cart.loadError}`);
        setChildren(node, [loadStatus, cart.loadError !== null && retry]);
        return;
      }
      lines.update(view.lines);

      setText(promo, view.promo.state === "none" ? "no promo"
        : view.promo.state === "applying" ? `applying ${view.promo.code}…` : `promo ${view.promo.code}`);
      setChildren(promoRow, [promo, view.promo.state === "applied" && removePromo]);
      removePromo.disabled = apply.disabled = !cart.open;

      const { amounts } = view;
      setText(subtotal, `subtotal ${amounts ? usd(amounts.subtotal) : "updating…"}`);
      setText(discount, `discount ${amounts ? `-${usd(amounts.discount)}` : "updating…"}`);
      setText(delivery, `delivery ${amounts ? usd(amounts.delivery) : "updating…"}`);
      setText(total, `total ${amounts ? usd(amounts.total) : "updating…"}`);

      place.disabled = !cart.canPlace;
      const status = cart.placing ? "placing order…"
        : cart.placed ? `order #${cart.placed.id} placed · ${usd(cart.placed.total)}` : null;
      const promoErrorText = cart.promoErrors.text();
      const orderErrorText = cart.orderErrors.text();
      setChildren(node, [
        view.lines.length ? lines.node : empty,
        promoRow,
        form,
        promoErrorText !== null && setText(promoError, promoErrorText),
        subtotal,
        view.discounted && discount,
        delivery,
        total,
        place,
        status !== null && setText(orderStatus, status),
        orderErrorText !== null && setText(orderError, orderErrorText),
      ]);
    },
  };
}
