import { fetchProducts } from "./api.js";
import type { Aisle, Product } from "./api.js";
import type { CartStore } from "./cart";
import { button, el, keyedList, messageOf, setChildren, setText, usd } from "./dom";
import type { Page } from "./main";

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];

export function shopPage(cart: CartStore, changed: () => void): Page {
  let aisle: Aisle = "fruit";
  let list: { state: "loading" } | { state: "error"; message: string } | { state: "ready"; products: Product[] };

  const load = () => {
    const mine: typeof list = { state: "loading" };
    list = mine;
    // an answer counts only while its own request is the one being waited for
    const settle = (next: typeof list) => { if (list === mine) { list = next; changed(); } };
    fetchProducts(aisle).then(
      products => settle({ state: "ready", products }),
      e => settle({ state: "error", message: messageOf(e) }),
    );
  };

  const aisles = AISLES.map(name => ({
    name,
    node: button(`aisle-${name}`, name, () => {
      if (name === aisle && list.state !== "error") return;
      aisle = name;
      load();
      changed();
    }),
  }));
  const nav = el("div");
  nav.className = "buttons";
  nav.append(...aisles.map(a => a.node));

  const status = el("p");
  const retry = button("retry", "retry", () => { load(); changed(); });
  const rows = keyedList<Product>(p => p.sku, first => {
    let product = first;
    const node = el("li");
    const text = el("span", "product");
    const add = button("add", "add", () => cart.changeQuantity(product, 1));
    add.setAttribute("aria-label", `add ${first.name}`);
    node.append(text, add);
    return {
      node,
      update(p) {
        product = p;
        const qty = cart.quantity(p.sku);
        setText(text, `${p.name} · ${usd(p.price)} · ${p.stock} left${qty ? ` · in cart: ${qty}` : ""}`);
        add.disabled = !cart.open || qty >= p.stock;
      },
    };
  });
  const products = el("div", "products");
  const node = el("section");
  node.append(nav, products);

  load();
  return {
    node,
    render() {
      for (const a of aisles) a.node.setAttribute("aria-pressed", String(a.name === aisle));
      if (list.state === "ready") {
        rows.update(list.products);
        setChildren(products, [rows.node]);
      } else {
        setText(status, list.state === "loading" ? "loading" : `error: ${list.message}`);
        setChildren(products, [status, list.state === "error" && retry]);
      }
    },
  };
}
