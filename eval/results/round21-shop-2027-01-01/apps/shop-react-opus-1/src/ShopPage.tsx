import type { Aisle } from "./api.js";
import { quantityOf, usd } from "./cart.js";
import { canChangeCart, shownLines } from "./store.js";
import type { State, Store } from "./store.js";

const AISLES: { id: Aisle; label: string }[] = [
  { id: "fruit", label: "Fruit" },
  { id: "bakery", label: "Bakery" },
  { id: "dairy", label: "Dairy" },
];

export function ShopPage({ state, store }: { state: State; store: Store }) {
  const { products } = state;
  const lines = shownLines(state);
  return (
    <section aria-label="Shop">
      <div className="row" role="group" aria-label="Aisles">
        {AISLES.map(a => (
          <button key={a.id} type="button" data-testid={`aisle-${a.id}`} aria-pressed={a.id === state.aisle} onClick={() => store.chooseAisle(a.id)}>
            {a.label}
          </button>
        ))}
      </div>
      <div data-testid="products" aria-busy={products.status === "loading"}>
        {products.status === "loading" && <p>loading</p>}
        {products.status === "error" && (
          <>
            <p role="alert">{`error: ${products.message}`}</p>
            <button type="button" data-testid="retry" onClick={store.retryProducts}>Retry</button>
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
                  <button type="button" data-testid="add" aria-label={`Add ${p.name}`} disabled={!canChangeCart(state) || qty >= p.stock} onClick={() => store.add(p)}>
                    Add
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
