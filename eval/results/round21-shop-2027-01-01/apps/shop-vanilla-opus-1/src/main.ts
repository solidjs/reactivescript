import { CartStore } from "./cart";
import { cartPage } from "./cart-page";
import { button, el, messages, setChildren, setText } from "./dom";
import { ordersPage } from "./orders-page";
import { shopPage } from "./shop-page";
import { STYLES } from "./styles";

export type Page = {
  node: HTMLElement;
  /** The page comes on screen: it starts afresh, if it is one that leaving discards. */
  open(): void;
  close(): void;
  render(): void;
};

const TABS = ["shop", "cart", "orders"] as const;
type Tab = (typeof TABS)[number];

export default function mount(root: HTMLElement): void {
  const cart = new CartStore(render);
  const pages: Record<Tab, Page> = {
    shop: shopPage(cart, render),
    cart: cartPage(cart),
    orders: ordersPage(cart, render),
  };
  let open: Tab = "shop";

  const tabs = TABS.map(tab => button(`tab-${tab}`, tab, () => {
    if (tab === open) return;
    pages[open].close();
    open = tab;
    pages[open].open();
    render();
  }));
  const count = el("span", { testid: "cart-count", role: "status" });
  const header = el("header", { className: "row" }, [el("nav", { className: "row" }, tabs), count]);
  const changeError = el("div", { testid: "change-error", role: "alert" });
  const main = el("main");
  const app = el("div", { className: "corner-shop" });
  root.replaceChildren(el("style", { text: STYLES }), app);

  function render(): void {
    tabs.forEach((b, i) => {
      if (TABS[i] === open) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
    setText(count, cart.view ? `cart (${cart.view.count})` : "cart");
    pages[open].render();
    setChildren(main, [pages[open].node]);
    setChildren(app, [header, messages(changeError, cart.changeErrors.texts), main]);
  }

  cart.load();
  pages[open].open();
}
