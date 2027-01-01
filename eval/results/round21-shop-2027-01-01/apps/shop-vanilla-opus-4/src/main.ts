import { CartStore } from "./cart";
import { cartPage } from "./cartPage";
import { alertBox, button, el, setChildren, setText } from "./dom";
import { Cancellations, ordersPage } from "./ordersPage";
import { shopPage } from "./shopPage";

/** `update` brings the page in line with the cart */
export type Page = { node: HTMLElement; update(): void };

const TABS = ["shop", "cart", "orders"] as const;
type Tab = (typeof TABS)[number];

const CSS = `
.corner-shop { max-width: 40rem; margin: 0 auto; padding: 1rem; font: 1rem/1.5 system-ui, sans-serif; }
.corner-shop .bar { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; margin: .75rem 0; }
.corner-shop ul { list-style: none; margin: .75rem 0; padding: 0; }
.corner-shop li { display: flex; gap: .5rem; align-items: center; padding: .25rem 0; }
.corner-shop li > :first-child { flex: 1; min-width: 0; overflow-wrap: anywhere; text-align: left; }
.corner-shop button, .corner-shop input { font: inherit; padding: .25rem .75rem; }
.corner-shop [aria-pressed=true], .corner-shop [aria-current=page] { font-weight: 600; outline: 2px solid currentColor; outline-offset: -2px; }
.corner-shop .totals p { margin: 0; }
.corner-shop .error { color: #b00020; }
`;

export default function mount(root: HTMLElement): void {
  const cart = new CartStore(update);
  const cancellations = new Cancellations();

  const style = el("style", undefined, CSS);
  const app = el("div");
  app.className = "corner-shop";
  const nav = el("nav");
  nav.className = "bar";
  const tabs = TABS.map(t => button(`tab-${t}`, t, () => open(t)));
  const count = el("span", "cart-count");
  nav.append(...tabs, count);
  const changeError = alertBox("change-error");
  const main = el("main");

  const theCartPage = cartPage(cart);
  const pages: Record<Tab, () => Page> = {
    shop: () => shopPage(cart),
    cart: () => theCartPage,
    orders: () => ordersPage(cart, cancellations),
  };
  let tab: Tab = "shop";
  let page = pages[tab]();

  function open(next: Tab): void {
    if (next === tab) return;
    tab = next;
    page = pages[tab]();
    update();
  }

  function update(): void {
    TABS.forEach((t, i) => {
      if (t === tab) tabs[i]!.setAttribute("aria-current", "page");
      else tabs[i]!.removeAttribute("aria-current");
    });
    setText(count, cart.shown ? `cart (${cart.shown.lines.reduce((n, l) => n + l.qty, 0)})` : "cart");
    setChildren(app, [nav, cart.changeError === null ? null : setText(changeError, `change error: ${cart.changeError}`), main]);
    page.update();
    setChildren(main, [page.node]);
  }

  root.replaceChildren(style, app);
  void cart.load();
}
