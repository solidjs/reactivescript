import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import type { Aisle, Line } from "./api.js";
import { quantityOf, usd, type ChangeRequest } from "./cart";
import type { shopMachine } from "./shopMachine";

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];

type Props = {
  shop: ActorRefFrom<typeof shopMachine>;
  cartLines: Line[];
  editable: boolean;
  change: (request: ChangeRequest) => void;
};

export function ShopPage({ shop, cartLines, editable, change }: Props) {
  const state = useSelector(shop, s => s);
  const { aisle, products, error } = state.context;

  return (
    <section aria-label="shop">
      <div role="group" aria-label="aisles">
        {AISLES.map(name => (
          <button
            key={name}
            type="button"
            data-testid={`aisle-${name}`}
            aria-pressed={name === aisle}
            onClick={() => shop.send({ type: "aisle.choose", aisle: name })}
          >
            {name}
          </button>
        ))}
      </div>
      <div data-testid="products" aria-busy={state.matches("loading")}>
        {state.matches("loading") && <p>loading</p>}
        {state.matches("failed") && (
          <>
            <p role="alert">{`error: ${error}`}</p>
            <button type="button" data-testid="retry" onClick={() => shop.send({ type: "retry" })}>
              retry
            </button>
          </>
        )}
        {state.matches("ready") && (
          <ul>
            {products.map(({ sku, name, price, stock }) => {
              const qty = quantityOf(cartLines, sku);
              return (
                <li key={sku}>
                  <span data-testid="product">
                    {`${name} · ${usd(price)} · ${stock} left${qty > 0 ? ` · in cart: ${qty}` : ""}`}
                  </span>{" "}
                  <button
                    type="button"
                    data-testid="add"
                    aria-label={`add ${name}`}
                    disabled={!editable || qty >= stock}
                    onClick={() => change({ kind: "step", line: { sku, name, price }, by: 1, stock })}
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
