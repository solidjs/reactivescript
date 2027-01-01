import { useEffect, useState } from "react";
import { fetchProducts } from "./api.js";
import type { Aisle, Product } from "./api.js";
import { qtyOf, setQty, useCart } from "./cart";
import { errorMessage, usd } from "./format";

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];

export function ShopPage() {
  const [aisle, setAisle] = useState<Aisle>("fruit");
  return (
    <section>
      <nav>
        {AISLES.map(a => (
          <button key={a} data-testid={`aisle-${a}`} aria-pressed={a === aisle} onClick={() => setAisle(a)}>
            {a}
          </button>
        ))}
      </nav>
      <Products key={aisle} aisle={aisle} />
    </section>
  );
}

type Result = { attempt: number; products: Product[] } | { attempt: number; error: string };

/** one aisle's products; a fresh mount per aisle, so the list starts at `loading` each time */
function Products({ aisle }: { aisle: Aisle }) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const cart = useCart();

  useEffect(() => {
    let live = true;
    fetchProducts(aisle).then(
      products => {
        if (live) setResult({ attempt, products });
      },
      e => {
        if (live) setResult({ attempt, error: errorMessage(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [aisle, attempt]);

  const current = result && result.attempt === attempt ? result : null;
  if (!current) return <section data-testid="products">loading</section>;
  if ("error" in current) {
    return (
      <section data-testid="products">
        <p>{`error: ${current.error}`}</p>
        <button data-testid="retry" onClick={() => setAttempt(a => a + 1)}>
          retry
        </button>
      </section>
    );
  }
  return (
    <section data-testid="products">
      <ul>
        {current.products.map(p => {
          const qty = cart.view ? qtyOf(cart.view.lines, p.sku) : 0;
          const text = `${p.name} · ${usd(p.price)} · ${p.stock} left${qty > 0 ? ` · in cart: ${qty}` : ""}`;
          return (
            <li key={p.sku}>
              <span data-testid="product">{text}</span>{" "}
              <button data-testid="add" disabled={cart.locked || qty >= p.stock} onClick={() => setQty(p, qty + 1)}>
                add
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
