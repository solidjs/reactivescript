import { useState } from "react";
import { fetchProducts } from "./api.js";
import type { Aisle } from "./api.js";
import { quantityOf } from "./cart.js";
import { usd } from "./money.js";
import { canChangeCart, shownCart } from "./shop.js";
import type { Shop, ShopState } from "./shop.js";
import { useLoad } from "./useLoad.js";

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];

export function ShopPage({ shop, state }: { shop: Shop; state: ShopState }) {
  const [aisle, setAisle] = useState<Aisle>("fruit");
  const [products, retry] = useLoad(fetchProducts, aisle);
  const lines = shownCart(state)?.lines ?? [];
  const locked = !canChangeCart(state);

  return (
    <main>
      <h1>Shop</h1>
      <div role="group" aria-label="Aisles">
        {AISLES.map(a => (
          <button key={a} type="button" data-testid={`aisle-${a}`} aria-pressed={a === aisle} onClick={() => setAisle(a)}>
            {a}
          </button>
        ))}
      </div>
      <div data-testid="products" aria-busy={products.status === "loading"}>
        {products.status === "loading" && <p>loading</p>}
        {products.status === "error" && (
          <>
            <p role="alert">{`error: ${products.message}`}</p>
            <button type="button" data-testid="retry" onClick={retry}>retry</button>
          </>
        )}
        {products.status === "ready" && (
          <ul>
            {products.data.map(p => {
              const qty = quantityOf(lines, p.sku);
              return (
                <li key={p.sku}>
                  <span data-testid="product">
                    {`${p.name} · ${usd(p.price)} · ${p.stock} left${qty > 0 ? ` · in cart: ${qty}` : ""}`}
                  </span>{" "}
                  <button
                    type="button"
                    data-testid="add"
                    aria-label={`add ${p.name}`}
                    disabled={locked || qty >= p.stock}
                    onClick={() => shop.addOne(p)}
                  >
                    add
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </main>
  );
}
