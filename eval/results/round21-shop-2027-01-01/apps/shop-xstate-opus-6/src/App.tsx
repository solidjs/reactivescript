import { useActorRef, useSelector } from "@xstate/react";
import { appMachine } from "./appMachine";
import { shownCart } from "./cart";
import { CartPage } from "./CartPage";
import { OrdersPage } from "./OrdersPage";
import { ShopPage } from "./ShopPage";

const PAGES = ["shop", "cart", "orders"] as const;

export default function App() {
  const app = useActorRef(appMachine);
  const state = useSelector(app, s => s);
  const { context, children } = state;
  const page = state.value.page;
  const loaded = !state.matches({ cart: "loading" }) && !state.matches({ cart: "failed" });
  const cart = loaded ? shownCart(context.server, context.pending) : null;
  const editable = state.hasTag("editable");

  return (
    <>
      <header>
        <nav>
          {PAGES.map(name => (
            <button
              key={name}
              type="button"
              data-testid={`tab-${name}`}
              aria-current={page === name ? "page" : undefined}
              onClick={() => app.send({ type: `page.${name}` })}
            >
              {name}
            </button>
          ))}
        </nav>
        <p data-testid="cart-count">{cart ? `cart (${cart.lines.reduce((n, l) => n + l.qty, 0)})` : "cart"}</p>
      </header>
      {context.changeError && (
        <p role="alert" data-testid="change-error">{`change error: ${context.changeError.message}`}</p>
      )}
      <main>
        {page === "shop" && children.shop && (
          <ShopPage
            shop={children.shop}
            cartLines={cart?.lines ?? []}
            editable={editable}
            change={request => app.send({ type: "cart.change", request })}
          />
        )}
        {page === "cart" && <CartPage app={app} cart={cart} />}
        {page === "orders" && children.orders && (
          <OrdersPage
            page={children.orders}
            cancels={context.cancels}
            editable={editable}
            cancel={order => app.send({ type: "order.cancel", order })}
            change={request => app.send({ type: "cart.change", request })}
          />
        )}
      </main>
    </>
  );
}
