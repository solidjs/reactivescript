import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "./api.js";
import type { Aisle, Product } from "./api.js";
import { canChange, type CartState, type CartStore, type View } from "./cart";
import { errorMessage, usd, type Loaded } from "./util";

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];

type Props = { store: CartStore; state: CartState; view: View | null };

export function ShopPage({ store, state, view }: Props) {
  const [aisle, setAisle] = useState<Aisle>("fruit");
  const [list, setList] = useState<Loaded<Product[]>>({ kind: "loading" });
  const latest = useRef(0);

  const load = useCallback((a: Aisle) => {
    const token = ++latest.current;
    api.fetchProducts(a).then(
      items => {
        if (token === latest.current) setList({ kind: "ready", value: items });
      },
      e => {
        if (token === latest.current) setList({ kind: "error", message: errorMessage(e) });
      },
    );
  }, []);

  useEffect(() => {
    load("fruit");
  }, [load]);

  const choose = (a: Aisle) => {
    setAisle(a);
    setList({ kind: "loading" });
    load(a);
  };

  const retry = () => {
    setList({ kind: "loading" });
    load(aisle);
  };

  const ready = canChange(state);
  const qtyOf = (sku: string): number => view?.lines.find(l => l.sku === sku)?.qty ?? 0;

  return (
    <section>
      <div>
        {AISLES.map(a => (
          <button key={a} data-testid={`aisle-${a}`} aria-pressed={aisle === a} onClick={() => choose(a)}>
            {a}
          </button>
        ))}
      </div>
      <div data-testid="products">
        {list.kind === "loading" && "loading"}
        {list.kind === "error" && `error: ${list.message}`}
        {list.kind === "ready" && (
          <ul>
            {list.value.map(p => {
              const qty = qtyOf(p.sku);
              return (
                <li key={p.sku}>
                  <span data-testid="product">
                    {`${p.name} · ${usd(p.price)} · ${p.stock} left${qty > 0 ? ` · in cart: ${qty}` : ""}`}
                  </span>
                  <button data-testid="add" disabled={!ready || qty >= p.stock} onClick={() => store.step(p, 1)}>
                    add
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {list.kind === "error" && (
        <button data-testid="retry" onClick={retry}>
          retry
        </button>
      )}
    </section>
  );
}
