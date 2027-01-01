import { useEffect, useState } from "react";
import { CartPage } from "./CartPage";
import { OrdersPage } from "./OrdersPage";
import { createShop, ShopContext, shownCart, useShop, type Tab } from "./shop";
import { ShopPage } from "./ShopPage";

const PAGES: Record<Tab, () => React.ReactNode> = { shop: ShopPage, cart: CartPage, orders: OrdersPage };
const TABS: Tab[] = ["shop", "cart", "orders"];

const CSS = `
body { font-family: system-ui, sans-serif; margin: 0 auto; max-width: 44rem; padding: 1rem; }
ul { list-style: none; padding: 0; }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; margin: .5rem 0; }
button[aria-pressed=true], button[aria-current=page] { font-weight: bold; }
[role=alert] { color: #b00020; }
`;

export default function App() {
  const [shop] = useState(createShop);
  useEffect(() => shop.start(), [shop]);
  return (
    <ShopContext value={shop}>
      <style href="corner-shop" precedence="default">{CSS}</style>
      <Layout />
    </ShopContext>
  );
}

function Layout() {
  const [state, shop] = useShop();
  const cart = shownCart(state);
  const Page = PAGES[state.tab];
  return (
    <>
      <nav className="row">
        {TABS.map(tab => (
          <button key={tab} type="button" data-testid={`tab-${tab}`} aria-current={tab === state.tab ? "page" : undefined}
            onClick={() => shop.openTab(tab)}>
            {tab}
          </button>
        ))}
        <span data-testid="cart-count">{cart ? `cart (${cart.count})` : "cart"}</span>
      </nav>
      {state.changeError !== null && <p data-testid="change-error" role="alert">{`change error: ${state.changeError}`}</p>}
      <Page />
    </>
  );
}
