import { useActorRef, useSelector } from "@xstate/react";
import { CartContext } from "./cartContext";
import { cartMachine, cartStatus, shownCart } from "./cartMachine";
import { CartPage } from "./CartPage";
import { navMachine } from "./navMachine";
import { OrdersPage } from "./OrdersPage";
import { ShopPage } from "./ShopPage";

export default function App() {
  const cart = useActorRef(cartMachine);
  const nav = useActorRef(navMachine);
  const page = useSelector(nav, s => s.value);
  const status = useSelector(cart, cartStatus);
  const count = useSelector(cart, s => shownCart(s.context).count);
  const changeError = useSelector(cart, s => s.context.changeError?.message ?? null);

  const label = status === "loading" || status === "failed" ? "cart" : `cart (${count})`;

  return (
    <CartContext.Provider value={cart}>
      <header>
        <nav>
          <button data-testid="tab-shop" aria-pressed={page === "shop"} onClick={() => nav.send({ type: "goShop" })}>
            shop
          </button>{" "}
          <button data-testid="tab-cart" aria-pressed={page === "cart"} onClick={() => nav.send({ type: "goCart" })}>
            cart
          </button>{" "}
          <button data-testid="tab-orders" aria-pressed={page === "orders"} onClick={() => nav.send({ type: "goOrders" })}>
            orders
          </button>
        </nav>
        <span data-testid="cart-count">{label}</span>
      </header>
      {changeError !== null && <p data-testid="change-error">{`change error: ${changeError}`}</p>}
      {page === "shop" && <ShopPage />}
      {page === "cart" && <CartPage />}
      {page === "orders" && <OrdersPage />}
    </CartContext.Provider>
  );
}
