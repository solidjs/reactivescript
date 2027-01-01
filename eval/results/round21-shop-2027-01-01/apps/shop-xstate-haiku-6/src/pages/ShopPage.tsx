import { useMachine } from "@xstate/react";
import type { Aisle } from "../api";
import { useCart } from "../cart/useCart";
import { shopMachine } from "../shop/shopMachine";
import { usd } from "../messageOf";

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];

export default function ShopPage() {
  const [state, send] = useMachine(shopMachine);
  const { ref, view, canChange } = useCart();
  const { aisle, products, error } = state.context;

  return (
    <main>
      <nav>
        {AISLES.map((a) => (
          <button
            key={a}
            data-testid={`aisle-${a}`}
            aria-pressed={aisle === a}
            onClick={() => send({ type: "chooseAisle", aisle: a })}
          >
            {a}
          </button>
        ))}
      </nav>

      <section data-testid="products">
        {state.matches("loading") && "loading"}
        {state.matches("failed") && (
          <>
            <span>error: {error}</span>{" "}
            <button data-testid="retry" onClick={() => send({ type: "retry" })}>
              retry
            </button>
          </>
        )}
        {state.matches("loaded") && (
          <ul>
            {products.map((p) => {
              const inCart = view?.qtyOf(p.sku) ?? 0;
              const label = `${p.name} · ${usd(p.price)} · ${p.stock} left${inCart > 0 ? ` · in cart: ${inCart}` : ""}`;
              return (
                <li key={p.sku}>
                  <span data-testid="product">{label}</span>{" "}
                  <button
                    data-testid="add"
                    disabled={!canChange || inCart >= p.stock}
                    onClick={() => ref.send({ type: "adjust", sku: p.sku, name: p.name, price: p.price, by: 1 })}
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
