// The shop page: aisles, their products, and adding to the cart. Leaving the page discards it.
import { fetchProducts } from "./api.js";
import type { Aisle, Product } from "./api.js";
import { el, usd } from "./dom";
import { errorText } from "./store";
import type { Page, Store } from "./store";

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];

type Listing = { state: "loading" } | { state: "ready"; products: Product[] } | { state: "error"; message: string };

export function shopPage(store: Store): Page {
  let aisle: Aisle = "fruit";
  let listing: Listing = { state: "loading" };
  let request = 0;
  let alive = true;

  const aisleButtons = {} as Record<Aisle, HTMLElement>;
  for (const a of AISLES) aisleButtons[a] = el("button", { test: `aisle-${a}`, click: () => choose(a) }, a);
  const products = el("div", { test: "products" });
  const changeErr = el("div", { test: "change-error" });
  const root = el("section", {}, el("nav", {}, ...AISLES.map(a => aisleButtons[a])), products, changeErr);

  function choose(a: Aisle): void {
    if (a === aisle) return;
    aisle = a;
    load();
  }

  function load(): void {
    const id = ++request;
    listing = { state: "loading" };
    render();
    fetchProducts(aisle).then(
      list => {
        if (!alive || id !== request) return;
        listing = { state: "ready", products: list };
        render();
      },
      e => {
        if (!alive || id !== request) return;
        listing = { state: "error", message: errorText(e) };
        render();
      },
    );
  }

  function productRow(p: Product): HTMLElement {
    const qty = store.shownQty(p.sku);
    const text = `${p.name} · ${usd(p.price)} · ${p.stock} left${qty > 0 ? ` · in cart: ${qty}` : ""}`;
    return el(
      "li",
      {},
      el("span", { test: "product" }, text),
      " ",
      el("button", {
        test: "add",
        disabled: store.locked || qty >= p.stock,
        click: () => store.change(p, store.shownQty(p.sku) + 1),
      }, "add"),
    );
  }

  function render(): void {
    for (const a of AISLES) aisleButtons[a].setAttribute("aria-pressed", String(a === aisle));
    if (listing.state === "loading") {
      products.replaceChildren("loading");
    } else if (listing.state === "error") {
      products.replaceChildren(`error: ${listing.message}`, " ", el("button", { test: "retry", click: load }, "retry"));
    } else {
      products.replaceChildren(el("ul", {}, ...listing.products.map(productRow)));
    }
    changeErr.textContent = store.changeError ?? "";
  }

  const off = store.subscribe(render);
  load();
  return {
    el: root,
    destroy() {
      alive = false;
      off();
    },
  };
}
