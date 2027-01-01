import { fetchProducts } from "./api.js";
import type { Aisle, Product } from "./api.js";
import { button, el, keyedRows, messageOf, setChildren, setText, usd } from "./dom.js";
import type { Page } from "./page.js";
import type { Store } from "./store.js";

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];

export function shopPage(store: Store): Page {
  let aisle: Aisle = "fruit";
  let list: { state: "loading" } | { state: "failed"; message: string } | { state: "ready"; products: Product[] };
  let request = 0; // only the latest request's answer counts

  const tabs = AISLES.map(a => button(`aisle-${a}`, a, () => { if (a !== aisle) { aisle = a; load(); } }));
  const status = el("p");
  const retry = button("retry", "retry", () => load());
  const rowsBox = el("ul");
  const products = el("div", { testid: "products" });
  const node = el("section", {}, el("div", { class: "shop-row" }, ...tabs), products);

  const rows = keyedRows(
    (p: Product) => p.sku,
    p => {
      const row = { product: p, text: el("span", { testid: "product" }), add: button("add", "add", () => store.changeBy(row.product, 1)), node: el("li") };
      row.add.setAttribute("aria-label", `add ${p.name}`);
      row.node.append(row.text, row.add);
      return row;
    },
    (row, p) => {
      row.product = p;
      const qty = store.qtyOf(p.sku);
      setText(row.text, `${p.name} · ${usd(p.price)} · ${p.stock} left${qty ? ` · in cart: ${qty}` : ""}`);
      row.add.disabled = !store.canChange || qty >= p.stock;
    },
  );

  function load(): void {
    const mine = ++request;
    list = { state: "loading" };
    render();
    fetchProducts(aisle).then(
      products => { if (mine === request) { list = { state: "ready", products }; render(); } },
      e => { if (mine === request) { list = { state: "failed", message: messageOf(e) }; render(); } },
    );
  }

  function render(): void {
    tabs.forEach((t, i) => t.setAttribute("aria-pressed", String(AISLES[i] === aisle)));
    if (list.state === "ready") {
      setChildren(rowsBox, rows(list.products));
      setChildren(products, [rowsBox]);
    } else {
      setText(status, list.state === "loading" ? "loading" : `error: ${list.message}`);
      setChildren(products, [status, list.state === "failed" && retry]);
    }
  }

  load();
  return { node, render, dispose: () => { request++; } };
}
