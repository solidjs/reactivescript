import { fetchProducts } from "./api.js";
import type { Aisle, Product } from "./api.js";
import type { CartStore } from "./cart";
import { alertBox, button, el, keyedRows, messageOf, setChildren, setText, usd } from "./dom";
import type { Page } from "./main";

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];
type List = { state: "loading" } | { state: "failed"; message: string } | { state: "ready"; products: Product[] };

export function shopPage(cart: CartStore): Page {
  let aisle: Aisle = "fruit";
  let list: List = { state: "loading" };
  let asked = 0;

  const node = el("section");
  const aisles = el("div");
  aisles.className = "bar";
  const aisleButtons = AISLES.map(a => button(`aisle-${a}`, a, () => {
    if (a === aisle && list.state !== "failed") return;
    aisle = a;
    load();
  }));
  aisles.append(...aisleButtons);
  const products = el("div", "products");
  node.append(aisles, products);

  const loading = el("p", undefined, "loading");
  const error = alertBox();
  const retry = button("retry", "retry", () => load());
  const ul = el("ul");

  const rows = keyedRows<Product, string>(p => p.sku, () => {
    let product: Product;
    const li = el("li");
    const text = el("span", "product");
    const add = button("add", "add", () => {
      const qty = cart.quantityOf(product.sku);
      if (qty < product.stock) cart.setQuantity(product, qty + 1);
    });
    li.append(text, add);
    return {
      node: li,
      update(p) {
        product = p;
        const qty = cart.quantityOf(p.sku);
        setText(text, `${p.name} · ${usd(p.price)} · ${p.stock} left${qty ? ` · in cart: ${qty}` : ""}`);
        add.disabled = !cart.editable || qty >= p.stock;
        add.setAttribute("aria-label", `add ${p.name}`);
      },
    };
  });

  async function load(): Promise<void> {
    const mine = ++asked;
    list = { state: "loading" };
    update();
    let answer: List;
    try {
      answer = { state: "ready", products: await fetchProducts(aisle) };
    } catch (e) {
      answer = { state: "failed", message: messageOf(e) };
    }
    if (mine !== asked) return; // another aisle was chosen meanwhile
    list = answer;
    update();
  }

  function update(): void {
    AISLES.forEach((a, i) => aisleButtons[i]!.setAttribute("aria-pressed", String(a === aisle)));
    if (list.state === "loading") setChildren(products, [loading]);
    else if (list.state === "failed") setChildren(products, [setText(error, `error: ${list.message}`), retry]);
    else {
      setChildren(ul, rows(list.products));
      setChildren(products, [ul]);
    }
  }

  void load();
  return { node, update };
}
