import { useEffect, useState } from "react";
import { fetchProducts, type Aisle, type Product } from "./api.js";
import { canChange, errorText, shownLines, useCartState, useCartStore, usd } from "./cart";

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];

type Req = { aisle: Aisle; attempt: number };
type Result = { req: Req; ok: true; products: Product[] } | { req: Req; ok: false; message: string };

export function ShopPage() {
  const store = useCartStore();
  const cart = useCartState();
  const [req, setReq] = useState<Req>({ aisle: "fruit", attempt: 0 });
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    let alive = true;
    fetchProducts(req.aisle).then(
      products => {
        if (alive) setResult({ req, ok: true, products });
      },
      (e: unknown) => {
        if (alive) setResult({ req, ok: false, message: errorText(e) });
      },
    );
    return () => {
      alive = false;
    };
  }, [req]);

  // a list answered for an earlier request is not shown: until this request is answered the page says loading
  const current = result !== null && result.req === req ? result : null;
  const lines = shownLines(cart);
  const can = canChange(cart);

  return (
    <section>
      <div>
        {AISLES.map(a => (
          <button
            key={a}
            data-testid={`aisle-${a}`}
            aria-pressed={req.aisle === a}
            onClick={() => setReq({ aisle: a, attempt: 0 })}
          >
            {a}
          </button>
        ))}
      </div>
      <div data-testid="products">
        {current === null ? (
          <p>loading</p>
        ) : !current.ok ? (
          <>
            <p>{`error: ${current.message}`}</p>
            <button data-testid="retry" onClick={() => setReq({ aisle: req.aisle, attempt: req.attempt + 1 })}>
              retry
            </button>
          </>
        ) : (
          <ul>
            {current.products.map(p => {
              const qty = lines.find(l => l.sku === p.sku)?.qty ?? 0;
              return (
                <li key={p.sku}>
                  <span data-testid="product">
                    {`${p.name} · ${usd(p.price)} · ${p.stock} left${qty > 0 ? ` · in cart: ${qty}` : ""}`}
                  </span>{" "}
                  <button
                    data-testid="add"
                    disabled={!can || qty >= p.stock}
                    onClick={() => store.setQuantity(p.sku, p.name, p.price, qty + 1)}
                  >
                    add
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
