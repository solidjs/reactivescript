import { useCallback, useState } from "react";
import { fetchProducts, type Aisle } from "./api.js";
import { usd } from "./money";
import { canChange, shownCart, useShop } from "./shop";
import { useLoad } from "./useLoad";

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];

export function ShopPage() {
  const [aisle, setAisle] = useState<Aisle>("fruit");
  const [attempt, setAttempt] = useState(0);
  return (
    <main>
      <div className="row" role="group" aria-label="Aisles">
        {AISLES.map(a => (
          <button key={a} type="button" data-testid={`aisle-${a}`} aria-pressed={a === aisle} onClick={() => setAisle(a)}>
            {a}
          </button>
        ))}
      </div>
      <div data-testid="products">
        <Products key={`${aisle} ${attempt}`} aisle={aisle} onRetry={() => setAttempt(n => n + 1)} />
      </div>
    </main>
  );
}

function Products({ aisle, onRetry }: { aisle: Aisle; onRetry: () => void }) {
  const [state, shop] = useShop();
  const products = useLoad(useCallback(() => fetchProducts(aisle), [aisle]));
  if (!products) return <p role="status">loading</p>;
  if ("error" in products) {
    return (
      <div className="row">
        <span role="alert">{`error: ${products.error}`}</span>
        <button type="button" data-testid="retry" onClick={onRetry}>retry</button>
      </div>
    );
  }
  const lines = shownCart(state)?.lines ?? [];
  return (
    <ul>
      {products.data.map(p => {
        const qty = lines.find(l => l.sku === p.sku)?.qty ?? 0;
        return (
          <li key={p.sku} className="row">
            <span data-testid="product">
              {`${p.name} · ${usd(p.price)} · ${p.stock} left${qty ? ` · in cart: ${qty}` : ""}`}
            </span>
            <button type="button" data-testid="add" aria-label={`add ${p.name}`}
              disabled={!canChange(state) || qty >= p.stock} onClick={() => shop.setQuantity(p, qty + 1)}>
              add
            </button>
          </li>
        );
      })}
    </ul>
  );
}
