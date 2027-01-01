import { useEffect, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CartPage } from "./CartPage";
import { OrdersPage } from "./OrdersPage";
import { ShopPage } from "./ShopPage";
import { ShopContext, createShop, useShop, viewCart } from "./shop";
import type { Tab } from "./shop";

const TABS: Tab[] = ["shop", "cart", "orders"];

const CSS = `
body { font: 16px/1.5 system-ui, sans-serif; margin: 0 auto; max-width: 44rem; padding: 1rem; }
ul { list-style: none; padding: 0; }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; margin: .5rem 0; }
button, input { font: inherit; padding: .25rem .75rem; }
button[aria-pressed="true"], button[aria-current="page"] { font-weight: 700; }
[role="alert"] { color: #b00020; }
`;

function createServices() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, networkMode: "always", refetchOnWindowFocus: false, refetchOnReconnect: false },
    },
  });
  const shop = createShop(() => {
    // An orders list that is open, or still being read, may predate the new order.
    const filter = { queryKey: ["orders"] };
    void client.cancelQueries(filter).then(() => client.invalidateQueries(filter));
  });
  return { client, shop };
}

export default function App() {
  const [{ client, shop }] = useState(createServices);
  useEffect(() => shop.start(), [shop]);
  return (
    <QueryClientProvider client={client}>
      <ShopContext value={shop}>
        <style>{CSS}</style>
        <Shell />
      </ShopContext>
    </QueryClientProvider>
  );
}

function Shell() {
  const { shop, state } = useShop();
  const { tab, visit, changeError } = state;
  const view = viewCart(state);
  return (
    <>
      <header className="row">
        <nav className="row" aria-label="Pages">
          {TABS.map(t => (
            <button key={t} type="button" data-testid={`tab-${t}`} aria-current={t === tab ? "page" : undefined} onClick={() => shop.openTab(t)}>
              {t}
            </button>
          ))}
        </nav>
        <span data-testid="cart-count">{view ? `cart (${view.count})` : "cart"}</span>
      </header>
      {changeError && <p data-testid="change-error" role="alert">{`change error: ${changeError.message}`}</p>}
      {tab === "shop" && <ShopPage key={visit} />}
      {tab === "cart" && <CartPage key={visit} />}
      {tab === "orders" && <OrdersPage key={visit} />}
    </>
  );
}
