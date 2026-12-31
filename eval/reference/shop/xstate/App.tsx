import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import { AppActor } from "./appMachine";
import { shown, type cartMachine } from "./cartMachine";
import ShopPage from "./ShopPage";
import CartPage from "./CartPage";
import OrdersPage from "./OrdersPage";

export type CartRef = ActorRefFrom<typeof cartMachine>;

export default function App() {
  return (
    <AppActor.Provider>
      <Pages />
    </AppActor.Provider>
  );
}

function Pages() {
  const app = AppActor.useActorRef();
  const { cart, shop, orders } = AppActor.useSelector(s => s.children);
  const onCart = AppActor.useSelector(s => s.matches("cart"));
  return (
    <div>
      <nav>
        <button type="button" data-testid="tab-shop" onClick={() => app.send({ type: "tab.shop" })}>Shop</button>{" "}
        <button type="button" data-testid="tab-cart" onClick={() => app.send({ type: "tab.cart" })}>Cart</button>{" "}
        <button type="button" data-testid="tab-orders" onClick={() => app.send({ type: "tab.orders" })}>Orders</button>{" "}
        {cart && <CartCount cart={cart} />}
      </nav>
      {cart && shop && <ShopPage key={shop.sessionId} actor={shop} cart={cart} />}
      {cart && onCart && <CartPage cart={cart} />}
      {cart && orders && <OrdersPage key={orders.sessionId} actor={orders} cart={cart} />}
      {cart && <ChangeError cart={cart} />}
    </div>
  );
}

function CartCount({ cart }: { cart: CartRef }) {
  const text = useSelector(cart, s => (s.context.server ? `cart (${shown(s.context).count})` : "cart"));
  return <span data-testid="cart-count">{text}</span>;
}

function ChangeError({ cart }: { cart: CartRef }) {
  const error = useSelector(cart, s => s.context.changeError);
  return error ? <p data-testid="change-error">change error: {error}</p> : null;
}

/** whether the cart can be changed now: loaded, and no order being placed */
export const canChange = (s: ReturnType<CartRef["getSnapshot"]>) => s.context.server !== null && s.matches({ order: "idle" });
