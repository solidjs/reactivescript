import { useActorRef, useSelector } from "@xstate/react";
import { createMachine } from "xstate";
import CartPage from "./CartPage";
import { CartContext } from "./cartContext";
import { cartLabel, cartMachine } from "./cart";
import OrdersPage from "./OrdersPage";
import ShopPage from "./ShopPage";

/** which page is open; leaving a page unmounts it, so it starts fresh when opened again */
const navMachine = createMachine({
  id: "nav",
  initial: "shop",
  states: {
    shop: { on: { goCart: "cart", goOrders: "orders" } },
    cart: { on: { goShop: "shop", goOrders: "orders" } },
    orders: { on: { goShop: "shop", goCart: "cart" } },
  },
});

export default function App() {
  // the cart is loaded once, when the app opens, and shared by every page
  const cart = useActorRef(cartMachine);
  const nav = useActorRef(navMachine);
  const page = useSelector(nav, (s) => s.value as "shop" | "cart" | "orders");
  const badge = useSelector(cart, (s) => cartLabel(s.context));

  return (
    <CartContext.Provider value={cart}>
      <nav>
        <button data-testid="tab-shop" aria-pressed={page === "shop"} onClick={() => nav.send({ type: "goShop" })}>
          shop
        </button>{" "}
        <button data-testid="tab-cart" aria-pressed={page === "cart"} onClick={() => nav.send({ type: "goCart" })}>
          cart
        </button>{" "}
        <button data-testid="tab-orders" aria-pressed={page === "orders"} onClick={() => nav.send({ type: "goOrders" })}>
          orders
        </button>{" "}
        <span data-testid="cart-count">{badge}</span>
      </nav>
      {page === "shop" && <ShopPage />}
      {page === "cart" && <CartPage />}
      {page === "orders" && <OrdersPage />}
    </CartContext.Provider>
  );
}
