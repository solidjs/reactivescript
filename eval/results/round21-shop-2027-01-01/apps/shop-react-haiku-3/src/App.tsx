import { useEffect, useState } from "react";
import { CartPage } from "./CartPage";
import { OrdersPage } from "./OrdersPage";
import { ShopPage } from "./ShopPage";
import { countOf, ensureCart, useCart } from "./cart";

type Page = "shop" | "cart" | "orders";

export default function App() {
  const [page, setPage] = useState<Page>("shop");
  const cart = useCart();

  useEffect(() => {
    ensureCart();
  }, []);

  return (
    <main>
      <nav>
        <button data-testid="tab-shop" onClick={() => setPage("shop")}>
          shop
        </button>
        <button data-testid="tab-cart" onClick={() => setPage("cart")}>
          cart
        </button>
        <button data-testid="tab-orders" onClick={() => setPage("orders")}>
          orders
        </button>
        <span data-testid="cart-count">{cart.view ? `cart (${countOf(cart.view)})` : "cart"}</span>
      </nav>
      {cart.changeError !== null && (
        <p data-testid="change-error">{`change error: ${cart.changeError.message}`}</p>
      )}
      {page === "shop" && <ShopPage />}
      {page === "cart" && <CartPage />}
      {page === "orders" && <OrdersPage />}
    </main>
  );
}
