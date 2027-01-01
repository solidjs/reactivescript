import type { Line } from "./api.js";
import { button, el, keyedRows, setChildren, setText, usd } from "./dom.js";
import type { Page } from "./page.js";
import type { Store } from "./store.js";

/** Made once and kept while other pages are open, so a half-typed code survives. */
export function cartPage(store: Store): Page {
  const loadStatus = el("p");
  const retry = button("retry-cart", "retry", () => store.loadCart());
  const empty = el("p", { testid: "empty", text: "your cart is empty" });
  const linesBox = el("ul");
  const subtotal = el("p", { testid: "subtotal" });
  const discount = el("p", { testid: "discount" });
  const delivery = el("p", { testid: "delivery" });
  const total = el("p", { testid: "total" });
  const contents = el("div");

  const promo = el("span", { testid: "promo" });
  const removePromo = button("remove-promo", "remove promo", () => store.removePromo());
  const promoBox = el("div", { class: "shop-row" });
  const input = el("input", { testid: "promo-input" });
  input.type = "text";
  input.autocomplete = "off";
  input.placeholder = "promo code";
  input.setAttribute("aria-label", "promo code");
  input.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) applyCode(); });
  const apply = button("apply", "apply", applyCode);
  const promoError = el("p", { testid: "promo-error" });
  const promoErrorBox = el("div", { role: "alert" });

  const placeOrder = button("place-order", "place order", () => store.placeOrder());
  const orderStatus = el("p", { testid: "order-status" });
  const orderStatusBox = el("div", { role: "status" });
  const orderError = el("p", { testid: "order-error" });
  const orderErrorBox = el("div", { role: "alert" });

  const node = el("section", {}, contents, el("div", { class: "shop-row" }, input, apply), promoErrorBox, placeOrder, orderStatusBox, orderErrorBox);

  const rows = keyedRows(
    (l: Line) => l.sku,
    l => {
      const row = {
        line: l,
        text: el("span", { testid: "line" }),
        minus: button("minus", "−", () => store.changeBy(row.line, -1)),
        plus: button("plus", "+", () => store.changeBy(row.line, 1)),
        remove: button("remove", "remove", () => store.setQuantity(row.line, 0)),
        node: el("li"),
      };
      row.minus.setAttribute("aria-label", `one less ${l.name}`);
      row.plus.setAttribute("aria-label", `one more ${l.name}`);
      row.remove.setAttribute("aria-label", `remove ${l.name}`);
      row.node.append(row.text, row.minus, row.plus, row.remove);
      return row;
    },
    (row, l) => {
      row.line = l;
      setText(row.text, `${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`);
      row.minus.disabled = row.plus.disabled = row.remove.disabled = !store.canChange;
    },
  );

  function applyCode(): void {
    const code = input.value.trim();
    if (!code) return;
    store.applyPromo(code, () => { if (input.value.trim() === code) input.value = ""; });
  }

  function render(): void {
    const { cart, remote } = store;
    if (cart) {
      const { amounts } = cart;
      setChildren(linesBox, rows(cart.lines));
      setText(subtotal, `subtotal ${amounts ? usd(amounts.subtotal) : "updating…"}`);
      setText(discount, `discount ${amounts ? `-${usd(amounts.discount)}` : "updating…"}`);
      setText(delivery, `delivery ${amounts ? usd(amounts.delivery) : "updating…"}`);
      setText(total, `total ${amounts ? usd(amounts.total) : "updating…"}`);
      setText(promo, cart.applying !== null ? `applying ${cart.applying}…` : cart.promo !== null ? `promo ${cart.promo}` : "no promo");
      removePromo.disabled = !store.canChange;
      setChildren(promoBox, [promo, cart.applying === null && cart.promo !== null && removePromo]);
      setChildren(contents, [cart.lines.length ? linesBox : empty, subtotal, cart.promo !== null && discount, delivery, total, promoBox]);
    } else {
      setText(loadStatus, remote.state === "failed" ? `cart error: ${remote.message}` : "loading cart");
      setChildren(contents, [loadStatus, remote.state === "failed" && retry]);
    }

    apply.disabled = !store.canChange;
    setText(promoError, `promo error: ${store.promoError.message}`);
    setChildren(promoErrorBox, [store.promoError.message !== null && promoError]);

    placeOrder.disabled = !store.canOrder;
    const { placed, placing } = store;
    setText(orderStatus, placing ? "placing order…" : placed ? `order #${placed.id} placed · ${usd(placed.total)}` : "");
    setChildren(orderStatusBox, [(placing || placed !== null) && orderStatus]);
    setText(orderError, `order error: ${store.orderError.message}`);
    setChildren(orderErrorBox, [store.orderError.message !== null && orderError]);
  }

  return { node, render, dispose() {} };
}
