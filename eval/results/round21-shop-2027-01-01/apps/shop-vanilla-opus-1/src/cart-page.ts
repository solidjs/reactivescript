import type { Line } from "./api.js";
import type { CartStore } from "./cart";
import { button, el, keyedList, messages, setChildren, setText } from "./dom";
import type { Page } from "./main";
import { usd } from "./util";

export function cartPage(cart: CartStore): Page {
  const message = el("p");
  const retry = button("retry-cart", "retry", () => cart.load());
  const empty = el("p", { testid: "empty", text: "your cart is empty" });
  const lines = el("ul");

  const subtotal = el("div", { testid: "subtotal" });
  const discount = el("div", { testid: "discount" });
  const delivery = el("div", { testid: "delivery" });
  const total = el("div", { testid: "total" });
  const totals = el("div", { className: "totals" });

  const promo = el("span", { testid: "promo" });
  const removePromo = button("remove-promo", "remove promo", () => cart.removePromo());
  const promoRow = el("div", { className: "row" });
  const input = el("input", { testid: "promo-input" });
  input.type = "text";
  input.autocomplete = "off";
  const applyCode = () => {
    const code = input.value.trim();
    if (!code) return;
    cart.applyPromo(code, () => {
      if (input.value.trim() === code) input.value = "";
    });
  };
  input.addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.isComposing) applyCode();
  });
  const apply = button("apply", "apply", applyCode);
  const promoForm = el("div", { className: "row" }, [el("label", { text: "Promo code " }, [input]), apply]);
  const promoError = el("div", { testid: "promo-error", role: "alert" });

  const placeOrder = button("place-order", "place order", () => cart.placeOrder());
  const orderStatus = el("p", { testid: "order-status", role: "status" });
  const orderError = el("div", { testid: "order-error", role: "alert" });

  const heading = el("h2", { text: "Cart" });
  const node = el("section");

  const renderLines = keyedList<Line>(lines, l => l.sku, first => {
    let line = first;
    const text = el("span", { testid: "line" });
    const minus = button("minus", "−", () => cart.setQuantity(line, line.qty - 1));
    const plus = button("plus", "+", () => cart.setQuantity(line, line.qty + 1));
    const remove = button("remove", "remove", () => cart.setQuantity(line, 0));
    return {
      node: el("li", { className: "row" }, [text, minus, plus, remove]),
      update(l) {
        line = l;
        setText(text, `${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`);
        minus.setAttribute("aria-label", `one fewer ${l.name}`);
        plus.setAttribute("aria-label", `one more ${l.name}`);
        remove.setAttribute("aria-label", `remove ${l.name}`);
        for (const b of [minus, plus, remove]) b.disabled = !cart.canChange;
      },
    };
  });

  return {
    node,
    open() {},
    close() {},
    render() {
      const { view } = cart;
      if (view) {
        renderLines(view.lines);

        const { amounts } = view;
        setText(subtotal, `subtotal ${amounts ? usd(amounts.subtotal) : "updating…"}`);
        setText(discount, `discount ${amounts ? `-${usd(amounts.discount)}` : "updating…"}`);
        setText(delivery, `delivery ${amounts ? usd(amounts.delivery) : "updating…"}`);
        setText(total, `total ${amounts ? usd(amounts.total) : "updating…"}`);
        setChildren(totals, [subtotal, view.hasDiscount && discount, delivery, total]);

        const p = view.promo;
        setText(promo, p.state === "none" ? "no promo" : p.state === "applying" ? `applying ${p.code}…` : `promo ${p.code}`);
        setChildren(promoRow, [promo, p.state === "applied" && removePromo]);
      } else {
        setText(message, cart.status === "loading" ? "loading cart" : `cart error: ${cart.loadError}`);
      }
      removePromo.disabled = !cart.canChange;
      apply.disabled = !cart.canChange;
      placeOrder.disabled = !cart.canPlaceOrder;
      setText(orderStatus, cart.orderStatus ?? "");

      setChildren(node, [
        heading,
        !view && message,
        cart.status === "failed" && retry,
        view && (view.lines.length ? lines : empty),
        view && promoRow,
        promoForm,
        messages(promoError, cart.promoErrors.texts),
        view && totals,
        placeOrder,
        cart.orderStatus !== null && orderStatus,
        messages(orderError, cart.orderErrors.texts),
      ]);
    },
  };
}
