import { useMachine, useSelector } from "@xstate/react";
import { type Page, appMachine } from "./appMachine";
import { CartPage } from "./CartPage";
import { cartView } from "./cartMachine";
import { OrdersPage } from "./OrdersPage";
import { ShopPage } from "./ShopPage";

const PAGES: Page[] = ["shop", "cart", "orders"];

export default function App() {
  const [app, send] = useMachine(appMachine);
  const { cart, cancellations } = app.context;
  const { products, orders } = app.children;
  const view = cartView(useSelector(cart, s => s));

  return (
    <>
      <header>
        <h1>Corner shop</h1>
        <nav>
          {PAGES.map(page => (
            <button key={page} type="button" data-testid={`tab-${page}`}
              aria-current={app.matches(page) ? "page" : undefined}
              onClick={() => send({ type: `open.${page}` })}>
              {page}
            </button>
          ))}
        </nav>
        <span data-testid="cart-count">{view.loaded ? `cart (${view.count})` : "cart"}</span>
      </header>
      {view.changeError && <p role="alert" data-testid="change-error">change error: {view.changeError.message}</p>}
      <main>
        {app.matches("shop") && products && <ShopPage products={products} cart={cart} />}
        {app.matches("cart") && <CartPage cart={cart} />}
        {app.matches("orders") && orders && <OrdersPage orders={orders} cart={cart} cancellations={cancellations} />}
      </main>
    </>
  );
}
