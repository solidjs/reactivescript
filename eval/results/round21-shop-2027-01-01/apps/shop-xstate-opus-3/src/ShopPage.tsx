import { useSelector } from "@xstate/react";
import type { Aisle } from "./api.js";
import { type CartRef, cartView } from "./cartMachine";
import { usd } from "./format";
import type { ProductsRef } from "./productsMachine";

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];

export function ShopPage({ products, cart }: { products: ProductsRef; cart: CartRef }) {
  const page = useSelector(products, s => s);
  const { editable, loaded, quantityOf } = cartView(useSelector(cart, s => s));

  return (
    <section>
      {AISLES.map(aisle => (
        <button key={aisle} type="button" data-testid={`aisle-${aisle}`} aria-pressed={page.context.aisle === aisle}
          onClick={() => products.send({ type: "aisle", aisle })}>
          {aisle}
        </button>
      ))}
      <div data-testid="products" aria-busy={page.matches("loading")}>
        {page.matches("loading") && <p>loading</p>}
        {page.matches("failed") && (
          <>
            <p role="alert">error: {page.context.error}</p>
            <button type="button" data-testid="retry" onClick={() => products.send({ type: "retry" })}>retry</button>
          </>
        )}
        {page.matches("ready") && (
          <ul>
            {page.context.products.map(product => {
              const { sku, name, price, stock } = product;
              const qty = loaded ? quantityOf(sku) : 0;
              return (
                <li key={sku}>
                  <span data-testid="product">
                    {`${name} · ${usd(price)} · ${stock} left${qty > 0 ? ` · in cart: ${qty}` : ""}`}
                  </span>{" "}
                  <button type="button" data-testid="add" disabled={!editable || qty >= stock}
                    onClick={() => cart.send({ type: "change", intent: { kind: "add", product } })}>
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
