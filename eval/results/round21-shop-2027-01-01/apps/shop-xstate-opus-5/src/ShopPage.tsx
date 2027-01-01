import { useMachine, useSelector } from "@xstate/react";
import type { Aisle } from "./api.js";
import { quantityOf, shownLines } from "./cart";
import { canChange, type CartRef } from "./cartMachine";
import { usd } from "./format";
import { shopMachine } from "./shopMachine";

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];

export function ShopPage({ cartRef }: { cartRef: CartRef }) {
  const [shop, send] = useMachine(shopMachine);
  const cart = useSelector(cartRef, s => s);
  const lines = shownLines(cart.context.server, cart.context.pending);
  const { aisle, products, error } = shop.context;

  return (
    <section>
      <div role="group" aria-label="Aisles">
        {AISLES.map(a => (
          <button
            key={a}
            type="button"
            data-testid={`aisle-${a}`}
            aria-pressed={a === aisle}
            onClick={() => send({ type: "aisle.choose", aisle: a })}
          >
            {a}
          </button>
        ))}
      </div>
      <div data-testid="products">
        {shop.matches("loading") && <p>loading</p>}
        {shop.matches("failed") && (
          <>
            <p role="alert">{`error: ${error}`}</p>
            <button type="button" data-testid="retry" onClick={() => send({ type: "retry" })}>
              retry
            </button>
          </>
        )}
        {shop.matches("ready") && (
          <ul>
            {products.map(({ sku, name, price, stock }) => {
              const qty = quantityOf(lines, sku);
              return (
                <li key={sku}>
                  <span data-testid="product">
                    {`${name} · ${usd(price)} · ${stock} left${qty > 0 ? ` · in cart: ${qty}` : ""}`}
                  </span>{" "}
                  <button
                    type="button"
                    data-testid="add"
                    aria-label={`add ${name}`}
                    disabled={!canChange(cart) || qty >= stock}
                    onClick={() =>
                      cartRef.send({ type: "quantity.step", item: { sku, name, price }, by: 1, max: stock })
                    }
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
