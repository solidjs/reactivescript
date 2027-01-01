import { useState } from "react";
import { CartPage } from "./CartPage";
import { CartProvider, useCart } from "./CartContext";
import { OrdersPage } from "./OrdersPage";
import { ShopPage } from "./ShopPage";

type Tab = "shop" | "cart" | "orders";
const TABS: Tab[] = ["shop", "cart", "orders"];

export default function App() {
  return (
    <CartProvider>
      <Shell />
    </CartProvider>
  );
}

function Shell() {
  const [tab, setTab] = useState<Tab>("shop");
  const cart = useCart();
  const count = cart.shown === null ? null : cart.shown.count;
  const changeError = cart.state.changeError;

  return (
    <div>
      <header>
        <nav>
          {TABS.map(t => (
            <button
              key={t}
              type="button"
              data-testid={`tab-${t}`}
              aria-current={tab === t ? "page" : undefined}
              onClick={() => setTab(t)}
            >
              {t}
            </button>
          ))}
        </nav>
        <span data-testid="cart-count">{count === null ? "cart" : `cart (${count})`}</span>
      </header>
      <main>
        {changeError !== null && (
          <p role="alert" data-testid="change-error">{`change error: ${changeError.message}`}</p>
        )}
        {tab === "shop" && <ShopPage />}
        {tab === "cart" && <CartPage />}
        {tab === "orders" && <OrdersPage />}
      </main>
    </div>
  );
}
