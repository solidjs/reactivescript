import { fetchProducts } from "./api.js";
import type { Aisle, Product } from "./api.js";
import type { CartStore } from "./cart";
import { button, el, keyedList, setChildren, setText } from "./dom";
import type { Page } from "./main";
import { messageOf, usd } from "./util";

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];

type Products = { status: "loading" } | { status: "failed"; message: string } | { status: "ready"; list: Product[] };

export function shopPage(cart: CartStore, changed: () => void): Page {
  let aisle: Aisle = "fruit";
  let products: Products = { status: "loading" };
  let request = 0; // only the latest request's answer counts

  function load(next: Aisle): void {
    const mine = ++request;
    aisle = next;
    products = { status: "loading" };
    const answer = (result: Products) => {
      if (mine !== request) return;
      products = result;
      changed();
    };
    changed();
    fetchProducts(next).then(
      list => answer({ status: "ready", list }),
      e => answer({ status: "failed", message: messageOf(e) }),
    );
  }

  const aisleButtons = AISLES.map(a => button(`aisle-${a}`, a, () => {
    if (a !== aisle || products.status === "failed") load(a);
  }));
  const message = el("p");
  const retry = button("retry", "retry", () => load(aisle));
  const list = el("ul");
  const container = el("div", { testid: "products" });
  const node = el("section", {}, [
    el("h2", { text: "Shop" }),
    el("div", { className: "row" }, aisleButtons),
    container,
  ]);

  const renderList = keyedList<Product>(list, p => p.sku, first => {
    let product = first;
    const text = el("span", { testid: "product" });
    const add = button("add", "add", () => {
      const qty = cart.quantityOf(product.sku);
      if (qty < product.stock) cart.setQuantity(product, qty + 1);
    });
    return {
      node: el("li", { className: "row" }, [text, add]),
      update(p) {
        product = p;
        const qty = cart.quantityOf(p.sku);
        setText(text, `${p.name} · ${usd(p.price)} · ${p.stock} left${qty ? ` · in cart: ${qty}` : ""}`);
        add.setAttribute("aria-label", `add ${p.name}`);
        add.disabled = !cart.canChange || qty >= p.stock;
      },
    };
  });

  return {
    node,
    open: () => load("fruit"),
    close: () => { request++; },
    render() {
      aisleButtons.forEach((b, i) => b.setAttribute("aria-pressed", String(AISLES[i] === aisle)));
      if (products.status === "ready") {
        renderList(products.list);
        setChildren(container, [list]);
      } else {
        setText(message, products.status === "loading" ? "loading" : `error: ${products.message}`);
        setChildren(container, [message, products.status === "failed" && retry]);
      }
    },
  };
}
