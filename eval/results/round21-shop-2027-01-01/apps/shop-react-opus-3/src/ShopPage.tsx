import { useState } from "react";
import { fetchProducts } from "./api.js";
import type { Aisle } from "./api.js";
import { usd } from "./money";
import { canChangeCart, cartView } from "./shop";
import type { Shop, ShopState } from "./shop";
import { useLoad } from "./useLoad";

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];
type Props = { shop: Shop; state: ShopState };

export function ShopPage({ shop, state }: Props) {
  const [aisle, setAisle] = useState<Aisle>("fruit");
  return (
    <main>
      <nav aria-label="Aisles">
        {AISLES.map(a => (
          <button key={a} type="button" data-testid={`aisle-${a}`} aria-pressed={a === aisle} onClick={() => setAisle(a)}>
            {a}
          </button>
        ))}
      </nav>
      <Products key={aisle} aisle={aisle} shop={shop} state={state} />
    </main>
  );
}

function Products({ aisle, shop, state }: Props & { aisle: Aisle }) {
  const { load, retry } = useLoad(fetchProducts, aisle);
  if (load.status === "loading") return <div data-testid="products">loading</div>;
  if (load.status === "failed") {
    return (
      <div data-testid="products">
        <span role="alert">error: {load.message}</span>{" "}
        <button type="button" data-testid="retry" onClick={retry}>retry</button>
      </div>
    );
  }
  const ready = state.load.status === "ready";
  const { lines } = cartView(state);
  return (
    <ul data-testid="products">
      {load.data.map(product => {
        const qty = ready ? (lines.find(l => l.sku === product.sku)?.qty ?? 0) : 0;
        return (
          <li key={product.sku}>
            <span data-testid="product">
              {`${product.name} · ${usd(product.price)} · ${product.stock} left${qty > 0 ? ` · in cart: ${qty}` : ""}`}
            </span>
            <button
              type="button"
              data-testid="add"
              aria-label={`add ${product.name}`}
              disabled={!canChangeCart(state) || qty >= product.stock}
              onClick={() => shop.add(product)}
            >
              add
            </button>
          </li>
        );
      })}
    </ul>
  );
}
