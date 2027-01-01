import { useEffect, useState } from "react";
import { CartPage } from "./CartPage";
import { OrdersPage } from "./OrdersPage";
import { ShopPage } from "./ShopPage";
import { shown, startCart, useStore } from "./store";

type Page = "shop" | "cart" | "orders";

export default function App() {
  const [page, setPage] = useState<Page>("shop");
  const s = useStore();

  useEffect(() => {
    startCart();
  }, []);

  const count = s.load.status === "ready"
    ? `cart (${shown(s).lines.reduce((n, l) => n + l.qty, 0)})`
    : "cart";

  return (
    <>
      <header>
        <nav>
          <button type="button" data-testid="tab-shop" onClick={() => setPage("shop")}>shop</button>
          <button type="button" data-testid="tab-cart" onClick={() => setPage("cart")}>cart</button>
          <button type="button" data-testid="tab-orders" onClick={() => setPage("orders")}>orders</button>
        </nav>
        <span data-testid="cart-count">{count}</span>
      </header>
      {s.changeError && <p data-testid="change-error">{`change error: ${s.changeError.message}`}</p>}
      <main>
        {page === "shop" && <ShopPage />}
        {page === "cart" && <CartPage />}
        {page === "orders" && <OrdersPage />}
      </main>
    </>
  );
}
