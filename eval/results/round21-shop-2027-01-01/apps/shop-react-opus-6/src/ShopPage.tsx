import { useState } from "react";
import { type Aisle, type Line, fetchProducts } from "./api.js";
import { quantityOf } from "./cart";
import { usd } from "./format";
import type { Shop } from "./store";
import { useLoad } from "./useLoad";

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];

export function ShopPage({ shop, lines, canChange }: { shop: Shop; lines: Line[]; canChange: boolean }) {
  const [aisle, setAisle] = useState<Aisle>("fruit");
  const [products, retry] = useLoad(fetchProducts, aisle);

  return (
    <main>
      <div role="group" aria-label="Aisles">
        {AISLES.map(a => (
          <button key={a} type="button" data-testid={`aisle-${a}`} aria-pressed={a === aisle} onClick={() => setAisle(a)}>
            {a}
          </button>
        ))}
      </div>
      <div data-testid="products" aria-busy={products.status === "loading"}>
        {products.status === "loading" && <p>loading</p>}
        {products.status === "failed" && (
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
                  </span>
                  <button
                    type="button"
                    data-testid="add"
                    aria-label={`add ${p.name}`}
                    disabled={!canChange || qty >= p.stock}
                    onClick={() => shop.add(p)}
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
