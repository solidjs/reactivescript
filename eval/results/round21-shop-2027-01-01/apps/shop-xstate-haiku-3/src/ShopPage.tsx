import { useActorRef, useSelector } from "@xstate/react";
import { useMemo } from "react";
import { type Aisle, type Product } from "./api.js";
import { viewOf } from "./cart";
import { ChangeError } from "./ChangeError";
import { useCartRef } from "./cartContext";
import { usd } from "./format";
import { shopMachine } from "./shop";

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];

export default function ShopPage() {
  const cart = useCartRef();
  const shop = useActorRef(shopMachine);
  const status = useSelector(shop, (s) => (s.matches("loading") ? "loading" : s.matches("failed") ? "failed" : "loaded"));
  const products = useSelector(shop, (s) => s.context.products);
  const error = useSelector(shop, (s) => s.context.error);
  const aisle = useSelector(shop, (s) => s.context.aisle);
  const cartContext = useSelector(cart, (s) => s.context);
  const view = useMemo(() => viewOf(cartContext), [cartContext]);

  const shownQty = (sku: string) => view.lines.find((l) => l.sku === sku)?.qty ?? 0;

  const addOne = (p: Product) =>
    cart.send({ type: "setQuantity", sku: p.sku, name: p.name, price: p.price, qty: shownQty(p.sku) + 1 });

  return (
    <main>
      <div>
        {AISLES.map((a) => (
          <button
            key={a}
            data-testid={`aisle-${a}`}
            aria-pressed={aisle === a}
            onClick={() => shop.send({ type: "pickAisle", aisle: a })}
          >
            {a}
          </button>
        ))}
      </div>
      <section data-testid="products">
        {status === "loading" && "loading"}
        {status === "failed" && (
          <>
            <p>{`error: ${error ?? ""}`}</p>
            <button data-testid="retry" onClick={() => shop.send({ type: "retry" })}>
              retry
            </button>
          </>
        )}
        {status === "loaded" && (
          <ul>
            {(products ?? []).map((p) => {
              const inCart = shownQty(p.sku);
              return (
                <li key={p.sku}>
                  <span data-testid="product">
                    {`${p.name} · ${usd(p.price)} · ${p.stock} left${inCart ? ` · in cart: ${inCart}` : ""}`}
                  </span>{" "}
                  <button
                    data-testid="add"
                    disabled={!view.loaded || view.placing || inCart >= p.stock}
                    onClick={() => addOne(p)}
                  >
                    add
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <ChangeError />
    </main>
  );
}
