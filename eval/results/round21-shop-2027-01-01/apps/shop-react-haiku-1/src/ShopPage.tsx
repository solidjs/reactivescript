import { useEffect, useState } from "react";
import { fetchProducts } from "./api.js";
import type { Aisle, Product } from "./api.js";
import { canChangeNow, errorText, setQty, shown, useStore } from "./store";
import { usd } from "./money";

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];

type Result = { key: string; products: Product[] } | { key: string; message: string };

export function ShopPage() {
  const [aisle, setAisle] = useState<Aisle>("fruit");
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const s = useStore();
  const key = `${aisle}#${attempt}`;

  useEffect(() => {
    let live = true;
    const k = `${aisle}#${attempt}`;
    fetchProducts(aisle).then(
      products => { if (live) setResult({ key: k, products }); },
      e => { if (live) setResult({ key: k, message: errorText(e) }); },
    );
    return () => { live = false; };
  }, [aisle, attempt]);

  const current = result && result.key === key ? result : null;
  const { lines } = shown(s);
  const free = canChangeNow(s);
  const inCart = (sku: string): number => lines.find(l => l.sku === sku)?.qty ?? 0;

  let body;
  if (!current) {
    body = "loading";
  } else if ("message" in current) {
    body = (
      <>
        {`error: ${current.message}`}{" "}
        <button type="button" data-testid="retry" onClick={() => setAttempt(n => n + 1)}>retry</button>
      </>
    );
  } else {
    body = (
      <ul>
        {current.products.map(p => {
          const n = inCart(p.sku);
          const text = `${p.name} · ${usd(p.price)} · ${p.stock} left${n > 0 ? ` · in cart: ${n}` : ""}`;
          return (
            <li key={p.sku}>
              <span data-testid="product">{text}</span>{" "}
              <button
                type="button"
                data-testid="add"
                disabled={!free || n >= p.stock}
                onClick={() => setQty(p.sku, p.name, p.price, n + 1)}
              >
                add
              </button>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <section>
      <nav>
        {AISLES.map(a => (
          <button key={a} type="button" data-testid={`aisle-${a}`} onClick={() => setAisle(a)}>
            {a}
          </button>
        ))}
      </nav>
      <div data-testid="products">{body}</div>
    </section>
  );
}
