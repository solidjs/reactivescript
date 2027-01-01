import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchProducts } from "./api.js";
import type { Aisle } from "./api.js";
import { usd } from "./format";
import { canChangeCart, useShop, viewCart } from "./shop";

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];

export function ShopPage() {
  const { shop, state } = useShop();
  const [aisle, setAisle] = useState<Aisle>("fruit");
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ["products", state.visit, aisle],
    queryFn: () => fetchProducts(aisle),
  });
  const lines = viewCart(state)?.lines ?? [];

  return (
    <main>
      <h1>Shop</h1>
      <div className="row" role="group" aria-label="Aisles">
        {AISLES.map(a => (
          <button key={a} type="button" data-testid={`aisle-${a}`} aria-pressed={a === aisle} onClick={() => setAisle(a)}>
            {a}
          </button>
        ))}
      </div>
      <section data-testid="products" aria-busy={isFetching}>
        {isFetching && (!data || error) && <p role="status">loading</p>}
        {!isFetching && error && (
          <div className="row">
            <span role="alert">{`error: ${error.message}`}</span>
            <button type="button" data-testid="retry" onClick={() => void refetch()}>retry</button>
          </div>
        )}
        {data && (
          <ul>
            {data.map(p => {
              const qty = lines.find(l => l.sku === p.sku)?.qty ?? 0;
              return (
                <li key={p.sku} className="row">
                  <span data-testid="product">
                    {`${p.name} · ${usd(p.price)} · ${p.stock} left${qty > 0 ? ` · in cart: ${qty}` : ""}`}
                  </span>
                  <button
                    type="button"
                    data-testid="add"
                    aria-label={`add ${p.name}`}
                    disabled={!canChangeCart(state) || qty >= p.stock}
                    onClick={() => shop.add(p)}
                  >
                    add
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}
