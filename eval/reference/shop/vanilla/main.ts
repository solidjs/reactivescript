// The corner shop: three pages behind tabs, and the cart badge. The cart (cart.ts) lives with the app; only the open
// page exists, and leaving it aborts its signal, which discards everything it was waiting for.
import { cart } from "./cart";
import { cartPage } from "./cartpage";
import { button, h } from "./dom";
import { ordersPage } from "./orders";
import { shopPage } from "./shop";

type Page = "shop" | "cart" | "orders";

export default function mount(root: HTMLElement): void {
  let current: AbortController | null = null;
  const badge = h("span", { testid: "cart-count" });
  const changeError = h("div");
  const pageEl = h("div");
  root.replaceChildren(
    h("nav", null, button("tab-shop", "Shop", () => open("shop")), " ", button("tab-cart", "Cart", () => open("cart")), " ",
      button("tab-orders", "Orders", () => open("orders")), " ", badge),
    pageEl, changeError);

  const render = () => {
    badge.textContent = cart.server ? `cart (${cart.count})` : "cart";
    changeError.replaceChildren(...(cart.changeError ? [h("p", { testid: "change-error" }, `change error: ${cart.changeError}`)] : []));
  };
  cart.subscribe(render);
  render();

  function open(page: Page) {
    current?.abort();
    current = new AbortController();
    const signal = current.signal;
    pageEl.replaceChildren(page === "shop" ? shopPage(signal) : page === "cart" ? cartPage(signal) : ordersPage(signal));
  }

  open("shop");
  void cart.fetch();
}
