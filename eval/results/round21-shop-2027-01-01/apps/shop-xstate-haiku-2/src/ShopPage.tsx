import { useMachine } from "@xstate/react";
import type { Aisle } from "./api.js";
import { shopMachine } from "./shop";
import { useCart } from "./useCart";
import { usd } from "./money";

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];

export function ShopPage() {
  const [snap, send] = useMachine(shopMachine);
  const { ref, shown, canChange } = useCart();
  const { aisle, products, error } = snap.context;

  return (
    <section>
      <div>
        {AISLES.map((a) => (
          <button key={a} data-testid={`aisle-${a}`} aria-pressed={aisle === a} onClick={() => send({ type: "AISLE", aisle: a })}>
            {a}
          </button>
        ))}
      </div>
      <div data-testid="products">
        {snap.matches("loading") && "loading"}
        {snap.matches("failed") && (
          <>
            <p>error: {error}</p>
            <button data-testid="retry" onClick={() => send({ type: "RETRY" })}>
              retry
            </button>
          </>
        )}
        {snap.matches("loaded") &&
          products.map((p) => {
            const qty = shown?.lines.find((l) => l.sku === p.sku)?.qty ?? 0;
            const full = qty >= p.stock;
            return (
              <div key={p.sku}>
                <span data-testid="product">
                  {`${p.name} · ${usd(p.price)} · ${p.stock} left${qty > 0 ? ` · in cart: ${qty}` : ""}`}
                </span>
                <button
                  data-testid="add"
                  disabled={!canChange || full}
                  onClick={() => ref.send({ type: "ADJUST", line: { sku: p.sku, name: p.name, price: p.price }, by: 1 })}
                >
                  add
                </button>
              </div>
            );
          })}
      </div>
    </section>
  );
}
