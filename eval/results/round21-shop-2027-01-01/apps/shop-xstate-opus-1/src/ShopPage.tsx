import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import type { Line, Product } from "./api.js";
import type { AppSend } from "./appMachine";
import { quantityOf } from "./cart";
import { usd } from "./format";
import type { shopMachine } from "./shopMachine";

const AISLES = ["fruit", "bakery", "dairy"] as const;

function productText({ name, price, stock }: Product, qty: number): string {
  return `${name} · ${usd(price)} · ${stock} left${qty > 0 ? ` · in cart: ${qty}` : ""}`;
}

type Props = { shop: ActorRefFrom<typeof shopMachine>; lines: Line[]; canChange: boolean; send: AppSend };

export function ShopPage({ shop, lines, canChange, send }: Props) {
  const snapshot = useSelector(shop, s => s);
  const { aisle, products, error } = snapshot.context;

  return (
    <>
      <div role="group" aria-label="aisles">
        {AISLES.map(a => (
          <button
            key={a}
            type="button"
            data-testid={`aisle-${a}`}
            aria-pressed={a === aisle}
            onClick={() => shop.send({ type: "aisle.choose", aisle: a })}
          >
            {a}
          </button>
        ))}
      </div>
      <div data-testid="products">
        {snapshot.matches("loading") && <p>loading</p>}
        {snapshot.matches("failed") && (
          <>
            <p role="alert">{`error: ${error}`}</p>
            <button type="button" data-testid="retry" onClick={() => shop.send({ type: "retry" })}>
              retry
            </button>
          </>
        )}
        {snapshot.matches("loaded") && (
          <ul>
            {products.map(product => {
              const qty = quantityOf(lines, product.sku);
              return (
                <li key={product.sku}>
                  <span data-testid="product">{productText(product, qty)}</span>{" "}
                  <button
                    type="button"
                    data-testid="add"
                    aria-label={`add ${product.name}`}
                    disabled={!canChange || qty >= product.stock}
                    onClick={() => send({ type: "cart.add", product })}
                  >
                    add
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
