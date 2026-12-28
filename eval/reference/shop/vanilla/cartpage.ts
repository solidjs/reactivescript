// The cart page: a view of the app's cart (cart.ts), plus its promo input. Leaving the page ends `signal`.
import { cart, usd } from "./cart";
import { button, h, textInput } from "./dom";

export function cartPage(signal: AbortSignal): HTMLElement {
  let code = "";
  const input = textInput("promo-input", "", v => { code = v; });
  const body = h("div");

  function render() {
    if (!cart.server) {
      const l = cart.load;
      body.replaceChildren(...(l.status === "error"
        ? [h("p", null, `cart error: ${l.message} `, button("retry-cart", "retry", () => void cart.fetch()))]
        : [h("p", null, "loading cart")]));
      return;
    }
    const s = cart.server, lines = cart.lines, promo = cart.promo, applying = cart.applying;
    const can = cart.canChange;
    const btn = (id: string, label: string, fn: () => void, disabled = !can) => { const b = button(id, label, fn); b.disabled = disabled; return b; };
    const amount = (id: string, label: string, cents: number, sign = "") => h("p", { testid: id }, `${label} ${cart.updating ? "updating…" : `${sign}${usd(cents)}`}`);
    const apply = btn("apply", "apply", () => {
      if (!code) return;
      const c = code;
      void cart.change({ kind: "promo", code: c }).then(ok => { if (ok && code === c) { code = ""; input.value = ""; } });
    });
    body.replaceChildren(
      ...(lines.length ? [] : [h("p", { testid: "empty" }, "your cart is empty")]),
      h("ul", null, ...lines.map(l => h("li", null,
        h("span", { testid: "line" }, `${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`), " ",
        btn("minus", "−", () => void cart.change({ kind: "qty", sku: l.sku, name: l.name, price: l.price, qty: l.qty - 1 })), " ",
        btn("plus", "+", () => void cart.change({ kind: "qty", sku: l.sku, name: l.name, price: l.price, qty: l.qty + 1 })), " ",
        btn("remove", "remove", () => void cart.change({ kind: "qty", sku: l.sku, name: l.name, price: l.price, qty: 0 }))))),
      amount("subtotal", "subtotal", s.subtotal),
      ...(promo !== null ? [amount("discount", "discount", s.discount, "-")] : []),
      amount("delivery", "delivery", s.delivery),
      amount("total", "total", s.total),
      h("div", null,
        h("p", { testid: "promo" }, applying ? `applying ${applying}…` : promo ? `promo ${promo}` : "no promo"),
        ...(promo && !applying ? [btn("remove-promo", "remove promo", () => void cart.change({ kind: "unpromo" }))] : []),
        input, " ", apply,
        ...(cart.promoError ? [h("p", { testid: "promo-error" }, `promo error: ${cart.promoError}`)] : [])),
      btn("place-order", "place order", () => void cart.order(), lines.length === 0 || cart.updating || cart.placing),
      h("p", { testid: "order-status" }, cart.placing ? "placing order…" : cart.placed ? `order #${cart.placed.id} placed · ${usd(cart.placed.total)}` : ""),
      ...(cart.orderError ? [h("p", { testid: "order-error" }, `order error: ${cart.orderError}`)] : []),
    );
  }

  const off = cart.subscribe(render);
  signal.addEventListener("abort", off);
  render();
  return h("section", null, body);
}
