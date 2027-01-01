import { useEffect, useState, useSyncExternalStore } from "react";
import { CartPage } from "./CartPage";
import { OrdersPage } from "./OrdersPage";
import { ShopPage } from "./ShopPage";
import { shownCart } from "./cart";
import { type Tab, canChangeCart, createShop } from "./store";

const TABS: Tab[] = ["shop", "cart", "orders"];

export default function App() {
  const [shop] = useState(createShop);
  const state = useSyncExternalStore(shop.subscribe, shop.getState);
  useEffect(() => shop.start(), [shop]);

  const cart = state.cart.status === "ready" ? shownCart(state.cart.server, state.changes) : null;
  const changeError = state.errors.change;

  return (
    <>
      <header>
        <nav>
          {TABS.map(t => (
            <button key={t} type="button" data-testid={`tab-${t}`} aria-current={t === state.tab ? "page" : undefined}
              onClick={() => shop.openTab(t)}>
              {t}
            </button>
          ))}
        </nav>
        <span data-testid="cart-count">{cart ? `cart (${cart.lines.reduce((n, l) => n + l.qty, 0)})` : "cart"}</span>
      </header>
      {changeError && <p role="alert" data-testid="change-error">{`change error: ${changeError.message}`}</p>}
      {state.tab === "shop" && <ShopPage shop={shop} lines={cart?.lines ?? []} canChange={canChangeCart(state)} />}
      {state.tab === "cart" && <CartPage shop={shop} state={state} cart={cart} />}
      {state.tab === "orders" && <OrdersPage shop={shop} state={state} />}
    </>
  );
}
