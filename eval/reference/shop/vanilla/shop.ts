// The shop page: the products of one aisle. Leaving the page ends `signal`.
import * as api from "./api";
import type { Aisle, Product } from "./api";
import { cart, usd } from "./cart";
import { button, errorMessage, h, latest } from "./dom";

type List = { status: "loading" } | { status: "error"; message: string } | { status: "ok"; products: Product[] };

export function shopPage(signal: AbortSignal): HTMLElement {
  let aisle: Aisle = "fruit";
  let list: List = { status: "loading" };
  const next = latest(signal);
  const listEl = h("div", { testid: "products" });

  async function load() {
    const mine = next();
    list = { status: "loading" };
    render();
    try {
      const products = await api.fetchProducts(aisle);
      if (mine.aborted) return;
      list = { status: "ok", products };
    } catch (e) {
      if (mine.aborted) return;
      list = { status: "error", message: errorMessage(e) };
    }
    render();
  }

  function render() {
    if (list.status === "loading") { listEl.replaceChildren(h("p", null, "loading")); return; }
    if (list.status === "error") { listEl.replaceChildren(h("p", null, `error: ${list.message} `, button("retry", "retry", () => void load()))); return; }
    const lines = cart.lines;
    listEl.replaceChildren(h("ul", null, ...list.products.map(p => {
      const qty = lines.find(l => l.sku === p.sku)?.qty ?? 0;
      const add = button("add", "add", () => void cart.change({ kind: "qty", sku: p.sku, name: p.name, price: p.price, qty: qty + 1 }));
      add.disabled = !cart.canChange || qty >= p.stock;
      return h("li", null, h("span", { testid: "product" }, `${p.name} · ${usd(p.price)} · ${p.stock} left${qty ? ` · in cart: ${qty}` : ""}`), " ", add);
    })));
  }

  const off = cart.subscribe(render);
  signal.addEventListener("abort", off);
  const aisles = (["fruit", "bakery", "dairy"] as const).map(a => button(`aisle-${a}`, a, () => { aisle = a; void load(); }));
  void load();
  return h("section", null, h("div", null, ...aisles), listEl);
}
