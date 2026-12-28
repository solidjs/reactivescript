import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import { canChange, type CartRef } from "./App";
import { shown } from "./cartMachine";
import type { shopMachine } from "./shopMachine";

export const usd = (c: number) => `$${(c / 100).toFixed(2)}`;

export default function ShopPage({ actor, cart }: { actor: ActorRefFrom<typeof shopMachine>; cart: CartRef }) {
  const state = useSelector(actor, s => s);
  const cartState = useSelector(cart, s => s);
  const { lines } = shown(cartState.context);
  const can = canChange(cartState);
  return (
    <section>
      <div>
        {(["fruit", "bakery", "dairy"] as const).map(a => (
          <button key={a} type="button" data-testid={`aisle-${a}`} onClick={() => actor.send({ type: "aisle", aisle: a })}>{a}</button>
        ))}
      </div>
      <div data-testid="products">
        {state.matches("loading") ? <p>loading</p> : state.matches("failed") ? (
          <p>error: {state.context.error} <button type="button" data-testid="retry" onClick={() => actor.send({ type: "retry" })}>retry</button></p>
        ) : (
          <ul>
            {state.context.products.map(p => {
              const qty = lines.find(l => l.sku === p.sku)?.qty ?? 0;
              return (
                <li key={p.sku}>
                  <span data-testid="product">{p.name} · {usd(p.price)} · {p.stock} left{qty ? ` · in cart: ${qty}` : ""}</span>{" "}
                  <button type="button" data-testid="add" disabled={!can || qty >= p.stock}
                    onClick={() => cart.send({ type: "change", change: { kind: "qty", sku: p.sku, name: p.name, price: p.price, qty: qty + 1 } })}>add</button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
