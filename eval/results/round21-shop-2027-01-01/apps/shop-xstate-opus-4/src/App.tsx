import { useMachine } from "@xstate/react";
import { appMachine } from "./appMachine";
import type { Tab } from "./appMachine";
import { countUnits, showCart } from "./cart";
import { CartPage } from "./CartPage";
import { OrdersPage } from "./OrdersPage";
import { ShopPage } from "./ShopPage";

const TABS: { tab: Tab; label: string }[] = [
  { tab: "shop", label: "Shop" },
  { tab: "cart", label: "Cart" },
  { tab: "orders", label: "Orders" },
];

export default function App() {
  const [state, send, app] = useMachine(appMachine);
  const { tab, cart, changes, changeError } = state.context;
  const shown = showCart(cart, changes);

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", maxWidth: 720, margin: "0 auto", padding: 16 }}>
      <header style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <nav style={{ display: "flex", gap: 8 }}>
          {TABS.map(t => (
            <button
              key={t.tab}
              type="button"
              data-testid={`tab-${t.tab}`}
              aria-current={t.tab === tab ? "page" : undefined}
              onClick={() => send({ type: "tab.open", tab: t.tab })}
            >
              {t.label}
            </button>
          ))}
        </nav>
        <span data-testid="cart-count">{state.matches("ready") ? `cart (${countUnits(shown.lines)})` : "cart"}</span>
      </header>
      {changeError && <p role="alert" data-testid="change-error">{`change error: ${changeError.message}`}</p>}
      {tab === "shop" && <ShopPage state={state} send={send} shown={shown} />}
      {tab === "cart" && <CartPage state={state} send={send} shown={shown} />}
      {tab === "orders" && <OrdersPage state={state} send={send} app={app} />}
    </main>
  );
}
