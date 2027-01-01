import { useEffect, useState } from "react";
import { fetchProducts } from "./api.js";
import type { Aisle, Product } from "./api.js";
import { type Async, canChange, messageOf, useCart, usd } from "./cart";

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];

export function ShopPage() {
  const { store, state, view } = useCart();
  const [aisle, setAisle] = useState<Aisle>("fruit");
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; value: Async<Product[]> } | null>(null);

  useEffect(() => {
    const requested = `${aisle}:${attempt}`;
    let live = true;
    fetchProducts(aisle).then(
      products => {
        if (live) setResult({ key: requested, value: { status: "ok", value: products } });
      },
      e => {
        if (live) setResult({ key: requested, value: { status: "error", message: messageOf(e) } });
      },
    );
    return () => {
      live = false;
    };
  }, [aisle, attempt]);

  const current = `${aisle}:${attempt}`;
  const products: Async<Product[]> = result && result.key === current ? result.value : { status: "loading" };
  const ready = canChange(state);

  return (
    <section>
      <nav>
        {AISLES.map(a => (
          <button key={a} data-testid={`aisle-${a}`} aria-pressed={a === aisle} onClick={() => setAisle(a)}>
            {a}
          </button>
        ))}
      </nav>

      {products.status === "loading" && <div data-testid="products">loading</div>}
      {products.status === "error" && (
        <>
          <div data-testid="products">error: {products.message}</div>
          <button data-testid="retry" onClick={() => setAttempt(n => n + 1)}>
            retry
          </button>
        </>
      )}
      {products.status === "ok" && (
        <ul data-testid="products">
          {products.value.map(p => {
            const inCart = view?.lines.find(l => l.sku === p.sku)?.qty ?? 0;
            const text = `${p.name} · ${usd(p.price)} · ${p.stock} left${inCart > 0 ? ` · in cart: ${inCart}` : ""}`;
            return (
              <li key={p.sku}>
                <span data-testid="product">{text}</span>{" "}
                <button
                  data-testid="add"
                  disabled={!ready || inCart >= p.stock}
                  onClick={() => store.setQty(p.sku, p.name, p.price, inCart + 1)}
                >
                  add
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
