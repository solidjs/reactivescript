import { useState } from "react";
import { useActorRef } from "@xstate/react";
import { cartMachine } from "./cart/cartMachine";
import { CartContext, useCart } from "./cart/useCart";
import CartPage from "./pages/CartPage";
import OrdersPage from "./pages/OrdersPage";
import ShopPage from "./pages/ShopPage";

type Tab = "shop" | "cart" | "orders";

const TABS: { tab: Tab; label: string }[] = [
  { tab: "shop", label: "shop" },
  { tab: "cart", label: "cart" },
  { tab: "orders", label: "orders" },
];

/** The header on every page: the tabs, the cart badge and the cart's change error. */
function Header({ tab, onTab }: { tab: Tab; onTab: (tab: Tab) => void }) {
  const { ctx, view } = useCart();
  const count = view === null ? null : view.lines.reduce((n, l) => n + l.qty, 0);

  return (
    <header>
      <nav>
        {TABS.map((t) => (
          <button
            key={t.tab}
            data-testid={`tab-${t.tab}`}
            aria-current={tab === t.tab ? "page" : undefined}
            onClick={() => onTab(t.tab)}
          >
            {t.label}
          </button>
        ))}
      </nav>
      <p data-testid="cart-count">{count === null ? "cart" : `cart (${count})`}</p>
      {ctx.changeError !== null && <p data-testid="change-error">change error: {ctx.changeError.message}</p>}
    </header>
  );
}

export default function App() {
  const cartRef = useActorRef(cartMachine);
  const [tab, setTab] = useState<Tab>("shop");

  return (
    <CartContext.Provider value={cartRef}>
      <Header tab={tab} onTab={setTab} />
      {tab === "shop" && <ShopPage />}
      {tab === "cart" && <CartPage />}
      {tab === "orders" && <OrdersPage />}
    </CartContext.Provider>
  );
}
