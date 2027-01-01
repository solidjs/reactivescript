import { cartPage } from "./cart.js";
import { button, el, setChildren, setText } from "./dom.js";
import { Selection, ordersPage } from "./orders.js";
import type { Page } from "./page.js";
import { shopPage } from "./shop.js";
import { addStyle } from "./style.js";
import { Store } from "./store.js";

type Tab = "shop" | "cart" | "orders";
const TABS: Tab[] = ["shop", "cart", "orders"];

export default function mount(root: HTMLElement): void {
  let tab: Tab = "shop";
  const store = new Store(render);
  const selection = new Selection();
  const cart = cartPage(store);

  const tabs = TABS.map(t => button(`tab-${t}`, t, () => open(t)));
  const count = el("span", { testid: "cart-count" });
  const changeError = el("p", { testid: "change-error" });
  const changeErrorBox = el("div", { role: "alert" });
  const main = el("main");

  const pageFor = (t: Tab): Page => (t === "shop" ? shopPage(store) : t === "cart" ? cart : ordersPage(store, selection));

  function open(t: Tab): void {
    if (t === tab) return;
    page.dispose();
    tab = t;
    page = pageFor(t);
    render();
  }

  function render(): void {
    tabs.forEach((b, i) => {
      if (TABS[i] === tab) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
    const shown = store.cart;
    setText(count, shown ? `cart (${shown.lines.reduce((n, l) => n + l.qty, 0)})` : "cart");
    setText(changeError, `change error: ${store.changeError.message}`);
    setChildren(changeErrorBox, [store.changeError.message !== null && changeError]);
    page.render();
    setChildren(main, [page.node]);
  }

  let page = pageFor(tab);
  addStyle();
  root.classList.add("shop");
  root.replaceChildren(el("nav", { class: "shop-row" }, ...tabs, count), changeErrorBox, main);
  store.loadCart();
}
