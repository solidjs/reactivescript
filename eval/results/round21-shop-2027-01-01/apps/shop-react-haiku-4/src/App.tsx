import { useEffect, useState } from "react";
import { CartContext, createCartStore, useCart } from "./cart";
import { CartPage } from "./CartPage";
import { OrdersPage } from "./OrdersPage";
import { ShopPage } from "./ShopPage";

type Page = "shop" | "cart" | "orders";

function Shell() {
  const { state, view } = useCart();
  const [page, setPage] = useState<Page>("shop");

  return (
    <main>
      <nav>
        <button data-testid="tab-shop" aria-pressed={page === "shop"} onClick={() => setPage("shop")}>
          shop
        </button>
        <button data-testid="tab-cart" aria-pressed={page === "cart"} onClick={() => setPage("cart")}>
          cart
        </button>
        <button data-testid="tab-orders" aria-pressed={page === "orders"} onClick={() => setPage("orders")}>
          orders
        </button>
        <span data-testid="cart-count">{view ? `cart (${view.count})` : "cart"}</span>
      </nav>
      {state.changeError && <p data-testid="change-error">change error: {state.changeError.message}</p>}
      {page === "shop" && <ShopPage />}
      {page === "cart" && <CartPage />}
      {page === "orders" && <OrdersPage />}
    </main>
  );
}

export default function App() {
  const [store] = useState(createCartStore);

  useEffect(() => {
    store.loadCart();
  }, [store]);

  return (
    <CartContext.Provider value={store}>
      <Shell />
    </CartContext.Provider>
  );
}
