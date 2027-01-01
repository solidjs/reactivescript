import { useActorRef, useSelector } from "@xstate/react";
import { shopPageMachine, type Aisle } from "./machines/shopPage";
import { isCartReady, shownLines, shownQty } from "./machines/app";
import { useApp } from "./context";
import { usd } from "./format";

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];

export function ShopPage() {
  const app = useApp();
  const shop = useActorRef(shopPageMachine);
  const page = useSelector(shop, (s) => s.context);
  const status = useSelector(shop, (s) =>
    s.matches("loading") ? "loading" : s.matches("failed") ? "failed" : "loaded",
  );
  const cart = useSelector(app, (s) => s.context);
  const ready = isCartReady(cart);
  const lines = shownLines(cart);

  return (
    <section>
      <nav>
        {AISLES.map((aisle) => (
          <button
            key={aisle}
            data-testid={`aisle-${aisle}`}
            aria-pressed={page.aisle === aisle}
            onClick={() => shop.send({ type: "AISLE", aisle })}
          >
            {aisle}
          </button>
        ))}
      </nav>

      <div data-testid="products">
        {status === "loaded" && (
          <ul>
            {page.products.map((p) => {
              const qty = shownQty(lines, p.sku);
              const inCart = qty > 0 ? ` · in cart: ${qty}` : "";
              return (
                <li key={p.sku}>
                  <span data-testid="product">{`${p.name} · ${usd(p.price)} · ${p.stock} left${inCart}`}</span>
                  <button
                    data-testid="add"
                    disabled={!ready || qty >= p.stock}
                    onClick={() => app.send({ type: "ADJUST", sku: p.sku, name: p.name, price: p.price, by: 1 })}
                  >
                    add
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {status === "loading" && "loading"}
        {status === "failed" && `error: ${page.error}`}
      </div>
      {status === "failed" && (
        <button data-testid="retry" onClick={() => shop.send({ type: "RETRY" })}>
          retry
        </button>
      )}
    </section>
  );
}
