import { useEffect, useState } from "react";
import { fetchProducts, type Aisle, type Product } from "./api";
import { errorMessage, usd, type Load } from "./cart";
import { useCart } from "./CartContext";

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];

export function ShopPage() {
  const [aisle, setAisle] = useState<Aisle>("fruit");
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; load: Load<Product[]> } | null>(null);
  const loadKey = `${aisle}#${attempt}`;

  useEffect(() => {
    let live = true;
    fetchProducts(aisle).then(
      value => { if (live) setResult({ key: loadKey, load: { status: "ok", value } }); },
      (e: unknown) => { if (live) setResult({ key: loadKey, load: { status: "error", message: errorMessage(e) } }); },
    );
    return () => { live = false; };
  }, [aisle, loadKey]);

  // A result only counts for the aisle and attempt it was asked for; any other shows loading.
  const load: Load<Product[]> = result?.key === loadKey ? result.load : { status: "loading" };

  return (
    <section>
      <nav>
        {AISLES.map(a => (
          <button
            key={a}
            type="button"
            data-testid={`aisle-${a}`}
            aria-pressed={a === aisle}
            onClick={() => setAisle(a)}
          >
            {a}
          </button>
        ))}
      </nav>
      <div data-testid="products">
        {load.status === "loading" && "loading"}
        {load.status === "error" && `error: ${load.message}`}
        {load.status === "ok" && (
          <ul>
            {load.value.map(p => <ProductRow key={p.sku} product={p} />)}
          </ul>
        )}
      </div>
      {load.status === "error" && (
        <button type="button" data-testid="retry" onClick={() => setAttempt(n => n + 1)}>
          retry
        </button>
      )}
    </section>
  );
}

function ProductRow({ product }: { product: Product }) {
  const cart = useCart();
  const inCart = cart.shown?.lines.find(l => l.sku === product.sku)?.qty ?? 0;
  const text = `${product.name} · ${usd(product.price)} · ${product.stock} left${inCart > 0 ? ` · in cart: ${inCart}` : ""}`;
  return (
    <li>
      <span data-testid="product">{text}</span>{" "}
      <button
        type="button"
        data-testid="add"
        disabled={!cart.canWrite || inCart >= product.stock}
        onClick={() => cart.changeQuantity(product.sku, product.name, product.price, inCart + 1)}
      >
        add
      </button>
    </li>
  );
}
