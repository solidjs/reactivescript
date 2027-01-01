import { AppContext, useCart } from "./AppContext";
import type { Page } from "./appMachine";
import { CartPage } from "./CartPage";
import { unitsIn } from "./cart";
import { OrdersPage } from "./OrdersPage";
import { ShopPage } from "./ShopPage";

const PAGES: Page[] = ["shop", "cart", "orders"];

export default function App() {
  return (
    <AppContext.Provider>
      <Shell />
    </AppContext.Provider>
  );
}

function Shell() {
  const app = AppContext.useActorRef();
  const page = AppContext.useSelector((snapshot) => snapshot.value.page);
  const changeError = AppContext.useSelector((snapshot) => snapshot.context.errors.change);
  const { shown } = useCart();

  return (
    <>
      <header>
        <nav>
          {PAGES.map((name) => (
            <button
              key={name}
              type="button"
              data-testid={`tab-${name}`}
              aria-current={name === page ? "page" : undefined}
              onClick={() => app.send({ type: "page.open", page: name })}
            >
              {name}
            </button>
          ))}
        </nav>
        <span data-testid="cart-count">{shown ? `cart (${unitsIn(shown.lines)})` : "cart"}</span>
      </header>
      {changeError && <p role="alert" data-testid="change-error">{`change error: ${changeError.message}`}</p>}
      {page === "shop" && <ShopPage />}
      {page === "cart" && <CartPage />}
      {page === "orders" && <OrdersPage />}
    </>
  );
}
