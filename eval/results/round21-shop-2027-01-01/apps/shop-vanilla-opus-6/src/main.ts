import { cartPage } from "./cart-page";
import { CartStore } from "./cart";
import { announced, button, el, setChildren, setText } from "./dom";
import { OrderActions, ordersPage } from "./orders-page";
import { shopPage } from "./shop-page";

export type Page = { node: HTMLElement; render(): void };
type Tab = "shop" | "cart" | "orders";

const CSS = `
.shop { font: 16px/1.5 system-ui, sans-serif; max-width: 40rem; margin: 0 auto; padding: 1rem; }
.shop header, .shop .buttons, .shop li, .shop form { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; }
.shop header { margin-bottom: 1rem; }
.shop ul { list-style: none; margin: .5rem 0; padding: 0; }
.shop li { padding: .25rem 0; }
.shop li > span { flex: 1; }
.shop p { margin: .5rem 0; }
.shop button, .shop input { font: inherit; padding: .25rem .75rem; }
.shop [aria-current], .shop [aria-pressed="true"] { font-weight: bold; }
.shop [role="alert"] { color: #b00020; }
`;

export default function mount(root: HTMLElement): void {
  let tab: Tab = "shop";
  let page: Page;

  const render = () => {
    const view = cart.view();
    setText(count, view ? `cart (${view.lines.reduce((n, l) => n + l.qty, 0)})` : "cart");
    for (const t of tabs) {
      if (t.name === tab) t.node.setAttribute("aria-current", "page");
      else t.node.removeAttribute("aria-current");
    }
    page.render();
    const error = cart.changeErrors.text();
    setChildren(shell, [style, header, error !== null && setText(changeError, error), page.node]);
  };

  const cart = new CartStore(render, () => actions.page?.refresh());
  const actions = new OrderActions(cart, render);
  // the cart page is kept between visits; the shop and orders pages are made anew each time they open
  const theCartPage = cartPage(cart);
  const openPage = (name: Tab): Page => {
    actions.page = null;
    if (name === "shop") return shopPage(cart, render);
    if (name === "cart") return theCartPage;
    return (actions.page = ordersPage(cart, actions, render));
  };

  const tabs = (["shop", "cart", "orders"] as const).map(name => ({
    name,
    node: button(`tab-${name}`, name, () => {
      if (name === tab) return;
      tab = name;
      page = openPage(name);
      render();
    }),
  }));
  const count = el("span", "cart-count");
  const changeError = announced("change-error", "alert");
  const nav = el("nav");
  nav.className = "buttons";
  nav.append(...tabs.map(t => t.node));
  const header = el("header");
  header.append(nav, count);
  const style = el("style", "", CSS);
  const shell = el("div");
  shell.className = "shop";

  page = openPage("shop");
  root.append(shell);
  cart.load();
}
