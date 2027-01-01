import { useMachine } from "@xstate/react";
import type { ActorRefFrom, SnapshotFrom } from "xstate";
import type { Aisle } from "./api.js";
import type { appMachine } from "./appMachine";
import { quantityOf, usd } from "./cart";
import type { ShownCart } from "./cart";
import { productsMachine } from "./pageMachines";

export type AppProps = {
  state: SnapshotFrom<typeof appMachine>;
  send: ActorRefFrom<typeof appMachine>["send"];
};

const AISLES: { aisle: Aisle; label: string }[] = [
  { aisle: "fruit", label: "Fruit" },
  { aisle: "bakery", label: "Bakery" },
  { aisle: "dairy", label: "Dairy" },
];

export function ShopPage({ state, send, shown }: AppProps & { shown: ShownCart }) {
  const [page, sendPage] = useMachine(productsMachine);
  const { aisle, products, error } = page.context;
  const canChange = state.matches({ ready: "open" });

  return (
    <section>
      <div role="group" aria-label="Aisles">
        {AISLES.map(a => (
          <button
            key={a.aisle}
            type="button"
            data-testid={`aisle-${a.aisle}`}
            aria-pressed={a.aisle === aisle}
            onClick={() => sendPage({ type: "choose", aisle: a.aisle })}
          >
            {a.label}
          </button>
        ))}
      </div>
      <div data-testid="products" aria-busy={page.matches("loading")}>
        {page.matches("loading") && <p>loading</p>}
        {page.matches("failed") && (
          <>
            <p role="alert">{`error: ${error}`}</p>
            <button type="button" data-testid="retry" onClick={() => sendPage({ type: "retry" })}>Try again</button>
          </>
        )}
        {page.matches("ready") && (
          <ul>
            {products.map(product => {
              const qty = quantityOf(shown.lines, product.sku);
              return (
                <li key={product.sku}>
                  <span data-testid="product">
                    {`${product.name} · ${usd(product.price)} · ${product.stock} left${qty > 0 ? ` · in cart: ${qty}` : ""}`}
                  </span>{" "}
                  <button
                    type="button"
                    data-testid="add"
                    aria-label={`Add ${product.name}`}
                    disabled={!canChange || qty >= product.stock}
                    onClick={() => send({ type: "cart.add", product })}
                  >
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
