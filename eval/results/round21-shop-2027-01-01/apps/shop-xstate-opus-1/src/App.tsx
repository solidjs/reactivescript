import { useMachine } from "@xstate/react";
import { appMachine } from "./appMachine";
import { countOf, viewCart } from "./cart";
import { CartPage } from "./CartPage";
import { OrdersPage } from "./OrdersPage";
import { ShopPage } from "./ShopPage";

const TABS = ["shop", "cart", "orders"] as const;

export default function App() {
  const [snapshot, send] = useMachine(appMachine);
  const { context, children } = snapshot;
  const loaded = snapshot.matches({ cart: "ready" });
  const canChange = snapshot.matches({ cart: { ready: "open" } });
  const cart = viewCart(context.server, context.pending);

  return (
    <>
      <header>
        <nav>
          {TABS.map(tab => (
            <button
              key={tab}
              type="button"
              data-testid={`tab-${tab}`}
              aria-current={snapshot.matches({ page: tab }) ? "page" : undefined}
              onClick={() => send({ type: `open.${tab}` })}
            >
              {tab}
            </button>
          ))}
        </nav>
        <span data-testid="cart-count">{loaded ? `cart (${countOf(cart.lines)})` : "cart"}</span>
      </header>
      {context.changeError !== null && (
        <p role="alert" data-testid="change-error">{`change error: ${context.changeError}`}</p>
      )}
      <main>
        {snapshot.matches({ page: "shop" }) && children.shop && (
          <ShopPage shop={children.shop} lines={cart.lines} canChange={canChange} send={send} />
        )}
        {snapshot.matches({ page: "cart" }) &&
          (loaded ? (
            <CartPage
              cart={cart}
              canChange={canChange}
              canPlace={snapshot.can({ type: "order.place" })}
              placing={snapshot.matches({ cart: { ready: "placing" } })}
              placed={context.placed}
              orderError={context.orderError}
              promoInput={context.promoInput}
              promoError={context.promoError}
              send={send}
            />
          ) : snapshot.matches({ cart: "failed" }) ? (
            <>
              <p role="alert">{`cart error: ${context.cartError}`}</p>
              <button type="button" data-testid="retry-cart" onClick={() => send({ type: "cart.retry" })}>
                retry
              </button>
            </>
          ) : (
            <p>loading cart</p>
          ))}
        {snapshot.matches({ page: "orders" }) && children.orders && (
          <OrdersPage page={children.orders} cancelled={context.cancelled} canReorder={canChange} />
        )}
      </main>
    </>
  );
}
