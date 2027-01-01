import { useActorRef, useSelector } from "@xstate/react";
import { AppContext } from "./context";
import { appMachine, cartCount, type Page } from "./machines/app";
import { CartPage } from "./CartPage";
import { OrdersPage } from "./OrdersPage";
import { ShopPage } from "./ShopPage";

const TABS: { page: Page; label: string }[] = [
  { page: "shop", label: "shop" },
  { page: "cart", label: "cart" },
  { page: "orders", label: "orders" },
];

export default function App() {
  const app = useActorRef(appMachine);
  const context = useSelector(app, (s) => s.context);

  return (
    <AppContext.Provider value={app}>
      <header>
        <nav>
          {TABS.map(({ page, label }) => (
            <button
              key={page}
              data-testid={`tab-${page}`}
              aria-current={context.page === page ? "page" : undefined}
              onClick={() => app.send({ type: "GO", page })}
            >
              {label}
            </button>
          ))}
        </nav>
        <span data-testid="cart-count">{cartCount(context)}</span>
      </header>

      {context.changeError && (
        <p data-testid="change-error">{`change error: ${context.changeError.message}`}</p>
      )}

      <main>
        {context.page === "shop" && <ShopPage />}
        {context.page === "cart" && <CartPage />}
        {context.page === "orders" && <OrdersPage />}
      </main>
    </AppContext.Provider>
  );
}
