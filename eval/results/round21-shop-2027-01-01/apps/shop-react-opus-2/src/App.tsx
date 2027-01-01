import { useEffect, useState, useSyncExternalStore } from "react";
import { CartPage } from "./CartPage.js";
import { OrdersPage } from "./OrdersPage.js";
import { ShopPage } from "./ShopPage.js";
import { createShop, shownCart } from "./shop.js";
import type { Tab } from "./shop.js";

const TABS: Tab[] = ["shop", "cart", "orders"];

export default function App() {
  const [shop] = useState(createShop);
  const state = useSyncExternalStore(shop.subscribe, shop.getState);
  useEffect(() => shop.start(), [shop]);

  const cart = shownCart(state);
  return (
    <>
      <header>
        <nav aria-label="Pages">
          {TABS.map(tab => (
            <button
              key={tab}
              type="button"
              data-testid={`tab-${tab}`}
              aria-current={tab === state.tab ? "page" : undefined}
              onClick={() => shop.openTab(tab)}
            >
              {tab}
            </button>
          ))}
        </nav>
        <span data-testid="cart-count">{cart ? `cart (${cart.lines.reduce((n, l) => n + l.qty, 0)})` : "cart"}</span>
      </header>
      {state.changeError && <p data-testid="change-error" role="alert">{`change error: ${state.changeError.message}`}</p>}
      {state.tab === "shop" && <ShopPage shop={shop} state={state} />}
      {state.tab === "cart" && <CartPage shop={shop} state={state} />}
      {state.tab === "orders" && <OrdersPage shop={shop} state={state} />}
    </>
  );
}
