// The app's shell: the tabs and the cart badge, and one page at a time under them.
import { cartPage } from "./cart";
import { el } from "./dom";
import { ordersPage } from "./orders";
import { shopPage } from "./shop";
import { Store } from "./store";
import type { Page } from "./store";

type Tab = "shop" | "cart" | "orders";
const TABS: Tab[] = ["shop", "cart", "orders"];
const PAGES: Record<Tab, (store: Store) => Page> = { shop: shopPage, cart: cartPage, orders: ordersPage };

export default function mount(root: HTMLElement): void {
  const store = new Store();

  const buttons = {} as Record<Tab, HTMLElement>;
  const badge = el("span", { test: "cart-count" }, "cart");
  const main = el("main");
  let current: Page | null = null;
  let currentTab: Tab | null = null;

  function open(tab: Tab): void {
    if (tab === currentTab) return;
    current?.destroy();
    current = PAGES[tab](store);
    currentTab = tab;
    main.replaceChildren(current.el);
    for (const t of TABS) buttons[t].setAttribute("aria-current", t === tab ? "page" : "false");
  }

  for (const t of TABS) buttons[t] = el("button", { test: `tab-${t}`, click: () => open(t) }, t);

  root.replaceChildren(el("header", {}, el("nav", {}, ...TABS.map(t => buttons[t])), badge), main);

  store.subscribe(() => {
    badge.textContent = store.loaded ? `cart (${store.shownCount()})` : "cart";
  });
  store.start();
  open("shop");
}
