import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { fetchProducts, type Aisle } from "./api";
import { cartKey, usd, useShownCart, type Change } from "./cart";

export default function ShopPage() {
  const [aisle, setAisle] = useState<Aisle>("fruit");
  const products = useQuery({ queryKey: ["products", aisle], queryFn: () => fetchProducts(aisle), gcTime: 0 });
  const cart = useShownCart();
  const change = useMutation<unknown, Error, Change>({ mutationKey: cartKey });

  return (
    <section>
      <div>
        {(["fruit", "bakery", "dairy"] as const).map(a => (
          <button key={a} type="button" data-testid={`aisle-${a}`} onClick={() => setAisle(a)}>{a}</button>
        ))}
      </div>
      <div data-testid="products">
        {products.isPending || (products.isError && products.isFetching) ? (
          <p>loading</p>
        ) : products.isError ? (
          <p>error: {products.error.message} <button type="button" data-testid="retry" onClick={() => void products.refetch()}>retry</button></p>
        ) : (
          <ul>
            {products.data.map(p => {
              const qty = cart.lines.find(l => l.sku === p.sku)?.qty ?? 0;
              return (
                <li key={p.sku}>
                  <span data-testid="product">{p.name} · {usd(p.price)} · {p.stock} left{qty ? ` · in cart: ${qty}` : ""}</span>{" "}
                  <button type="button" data-testid="add" disabled={!cart.canChange || qty >= p.stock}
                    onClick={() => change.mutate({ kind: "qty", sku: p.sku, name: p.name, price: p.price, qty: qty + 1 })}>add</button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
