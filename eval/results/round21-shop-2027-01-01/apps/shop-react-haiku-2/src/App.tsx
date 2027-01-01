import { useEffect, useState, useSyncExternalStore } from "react";
import { CartContext, CartStore, cartCount } from "./cart";
import { CartPage } from "./CartPage";
import { OrdersPage } from "./OrdersPage";
import { ShopPage } from "./ShopPage";

type Page = "shop" | "cart" | "orders";

const TABS: { page: Page; label: string }[] = [
  { page: "shop", label: "Shop" },
  { page: "cart", label: "Cart" },
  { page: "orders", label: "Orders" },
];

export default function App() {
  const [store] = useState(() => new CartStore());
  const [page, setPage] = useState<Page>("shop");

  useEffect(() => {
    store.start();
  }, [store]);

  const cart = useSyncExternalStore(store.subscribe, store.getState);

  return (
    <CartContext value={store}>
      <header>
        <nav>
          {TABS.map(t => (
            <button
              key={t.page}
              data-testid={`tab-${t.page}`}
              aria-current={page === t.page ? "page" : undefined}
              onClick={() => setPage(t.page)}
            >
              {t.label}
            </button>
          ))}
        </nav>
        <span data-testid="cart-count">{cartCount(cart)}</span>
      </header>
      {cart.changeError !== null && (
        <p data-testid="change-error" role="alert">{`change error: ${cart.changeError}`}</p>
      )}
      <main>
        {page === "shop" && <ShopPage />}
        {page === "cart" && <CartPage />}
        {page === "orders" && <OrdersPage />}
      </main>
    </CartContext>
  );
}
