import { useActorRef, useSelector } from "@xstate/react";
import type { Aisle } from "./api.js";
import { cartStatus, shownCart, lineQty } from "./cartMachine";
import { useCartRef } from "./cartContext";
import { shopMachine } from "./shopMachine";
import { usd } from "./format";

const AISLES: readonly Aisle[] = ["fruit", "bakery", "dairy"];

export function ShopPage() {
  const cart = useCartRef();
  const shop = useActorRef(shopMachine);
  const page = useSelector(shop, s => s.context);
  const status = useSelector(shop, s => (s.matches("loading") ? "loading" : s.matches("failed") ? "failed" : "loaded"));
  const cartState = useSelector(cart, cartStatus);
  const cartCtx = useSelector(cart, s => s.context);
  const lines = shownCart(cartCtx).lines;
  const canChange = cartState === "ready";

  return (
    <section>
      <div>
        {AISLES.map(aisle => (
          <button
            key={aisle}
            data-testid={`aisle-${aisle}`}
            aria-pressed={page.aisle === aisle}
            onClick={() => shop.send({ type: "aisle", aisle })}
          >
            {aisle}
          </button>
        ))}
      </div>
      <div data-testid="products">
        {status === "loading" && "loading"}
        {status === "failed" && (
          <>
            <span>{`error: ${page.error ?? ""}`}</span>{" "}
            <button data-testid="retry" onClick={() => shop.send({ type: "retry" })}>
              retry
            </button>
          </>
        )}
        {status === "loaded" && (
          <ul>
            {page.products.map(p => {
              const qty = lineQty(lines, p.sku);
              const text = `${p.name} · ${usd(p.price)} · ${p.stock} left${qty > 0 ? ` · in cart: ${qty}` : ""}`;
              return (
                <li key={p.sku}>
                  <span data-testid="product">{text}</span>{" "}
                  <button
                    data-testid="add"
                    disabled={!canChange || qty >= p.stock}
                    onClick={() => cart.send({ type: "change", sku: p.sku, name: p.name, price: p.price, change: 1 })}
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
