import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { CartStore, viewOf } from "./cart";
import { CartPage } from "./CartPage";
import { OrdersPage } from "./OrdersPage";
import { ShopPage } from "./ShopPage";

type Page = "shop" | "cart" | "orders";
const PAGES: Page[] = ["shop", "cart", "orders"];

export default function App() {
  const [store] = useState(() => new CartStore());
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const view = useMemo(() => viewOf(state), [state]);
  const [page, setPage] = useState<Page>("shop");

  useEffect(() => {
    store.load();
  }, [store]);

  return (
    <>
      <header>
        <nav>
          {PAGES.map(p => (
            <button key={p} data-testid={`tab-${p}`} aria-current={page === p ? "page" : undefined} onClick={() => setPage(p)}>
              {p}
            </button>
          ))}
        </nav>
        <span data-testid="cart-count">{view ? `cart (${view.count})` : "cart"}</span>
      </header>
      {state.changeError !== null && <p data-testid="change-error">{`change error: ${state.changeError.message}`}</p>}
      <main>
        {page === "shop" && <ShopPage store={store} state={state} view={view} />}
        {page === "cart" && <CartPage store={store} state={state} view={view} />}
        {page === "orders" && <OrdersPage store={store} state={state} />}
      </main>
    </>
  );
}
