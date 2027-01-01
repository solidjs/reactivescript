import { useState } from "react";
import { useMachine } from "@xstate/react";
import type { Aisle } from "./api.js";
import { AppContext, useCart } from "./AppContext";
import { quantityOf } from "./cart";
import { usd } from "./format";
import { productsMachine } from "./loadMachines";

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];

export function ShopPage() {
  const [aisle, setAisle] = useState<Aisle>("fruit");
  return (
    <main>
      <div role="group" aria-label="Aisles">
        {AISLES.map((name) => (
          <button key={name} type="button" data-testid={`aisle-${name}`} aria-pressed={name === aisle} onClick={() => setAisle(name)}>
            {name}
          </button>
        ))}
      </div>
      <div data-testid="products">
        <Products key={aisle} aisle={aisle} />
      </div>
    </main>
  );
}

function Products({ aisle }: { aisle: Aisle }) {
  const [state, send] = useMachine(productsMachine, { input: { aisle } });
  const app = AppContext.useActorRef();
  const { shown, canChange } = useCart();

  if (state.matches("failed")) {
    return (
      <>
        <p role="alert">{`error: ${state.context.error}`}</p>
        <button type="button" data-testid="retry" onClick={() => send({ type: "retry" })}>
          retry
        </button>
      </>
    );
  }
  if (!state.context.data) return <p>loading</p>;
  return (
    <ul>
      {state.context.data.map((product) => {
        const { sku, name, price, stock } = product;
        const qty = shown ? quantityOf(shown.lines, sku) : 0;
        return (
          <li key={sku}>
            <span data-testid="product">
              {`${name} · ${usd(price)} · ${stock} left${qty > 0 ? ` · in cart: ${qty}` : ""}`}
            </span>{" "}
            <button
              type="button"
              data-testid="add"
              aria-label={`add ${name}`}
              disabled={!canChange || qty >= stock}
              onClick={() => app.send({ type: "cart.change", change: { kind: "step", item: product, by: 1, max: stock } })}
            >
              add
            </button>
          </li>
        );
      })}
    </ul>
  );
}
