import { useEffect, useState, useSyncExternalStore } from "react";
import { CartPage } from "./CartPage.js";
import { OrdersPage } from "./OrdersPage.js";
import { ShopPage } from "./ShopPage.js";
import { unitsIn } from "./cart.js";
import { createStore, shownLines } from "./store.js";
import type { Page } from "./store.js";

const TABS: { id: Page; label: string }[] = [
  { id: "shop", label: "Shop" },
  { id: "cart", label: "Cart" },
  { id: "orders", label: "Orders" },
];

const CSS = `
.app { font-family: system-ui, sans-serif; max-width: 40rem; margin: 0 auto; padding: 1rem; }
.app ul { list-style: none; padding: 0; }
.app li { margin: .5rem 0; }
.app li > span { margin-right: .5rem; }
.app button, .app input { font: inherit; padding: .3rem .7rem; margin-right: .3rem; }
.app [aria-pressed=true], .app [aria-current=page] { font-weight: 600; outline: 2px solid currentColor; outline-offset: -2px; }
.app [role=alert] { color: #b00020; }
.app .row { display: flex; flex-wrap: wrap; align-items: center; gap: .3rem; margin: .75rem 0; }
.app .detail { border-top: 1px solid #ccc; }
`;

export default function App() {
  const [store] = useState(createStore);
  const state = useSyncExternalStore(store.subscribe, store.getState);
  useEffect(() => store.start(), [store]);

  return (
    <main className="app">
      <style>{CSS}</style>
      <nav className="row">
        {TABS.map(t => (
          <button key={t.id} type="button" data-testid={`tab-${t.id}`} aria-current={t.id === state.page ? "page" : undefined} onClick={() => store.openPage(t.id)}>
            {t.label}
          </button>
        ))}
        <span data-testid="cart-count">
          {state.cart.status === "ready" ? `cart (${unitsIn(shownLines(state))})` : "cart"}
        </span>
      </nav>
      {state.changeError !== null && <p role="alert" data-testid="change-error">{`change error: ${state.changeError}`}</p>}
      {state.page === "shop" && <ShopPage state={state} store={store} />}
      {state.page === "cart" && <CartPage state={state} store={store} />}
      {state.page === "orders" && <OrdersPage state={state} store={store} />}
    </main>
  );
}
