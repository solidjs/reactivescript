import { useEffect, useState, useSyncExternalStore } from "react";
import { CartPage } from "./CartPage";
import { OrdersPage } from "./OrdersPage";
import { ShopPage } from "./ShopPage";
import { cartView, createShop } from "./shop";

const TABS = ["shop", "cart", "orders"] as const;
const PAGES = { shop: ShopPage, cart: CartPage, orders: OrdersPage };

const CSS = `
body { font: 16px/1.5 system-ui, sans-serif; max-width: 40rem; margin: 2rem auto; padding: 0 1rem; }
ul { list-style: none; padding: 0; }
li { margin: .35rem 0; }
button, input { font: inherit; padding: .2rem .7rem; margin-right: .35rem; }
[data-testid="product"], [data-testid="line"] { margin-right: .7rem; }
[aria-pressed="true"], [aria-current="page"] { font-weight: 600; }
[role="alert"] { color: #b00020; }
`;

export default function App() {
  const [shop] = useState(createShop);
  const state = useSyncExternalStore(shop.subscribe, shop.getState);
  const [tab, setTab] = useState<(typeof TABS)[number]>("shop");
  useEffect(() => shop.start(), [shop]);

  const Page = PAGES[tab];
  const units = cartView(state).lines.reduce((sum, line) => sum + line.qty, 0);
  return (
    <>
      <style>{CSS}</style>
      <header>
        <nav aria-label="Pages">
          {TABS.map(t => (
            <button key={t} type="button" data-testid={`tab-${t}`} aria-current={t === tab ? "page" : undefined} onClick={() => setTab(t)}>
              {t}
            </button>
          ))}
          <span data-testid="cart-count">{state.load.status === "ready" ? `cart (${units})` : "cart"}</span>
        </nav>
        {state.changeError && <p data-testid="change-error" role="alert">{`change error: ${state.changeError.message}`}</p>}
      </header>
      <Page shop={shop} state={state} />
    </>
  );
}
