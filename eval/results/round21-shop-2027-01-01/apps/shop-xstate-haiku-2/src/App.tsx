import { useMachine } from "@xstate/react";
import { CartPage } from "./CartPage";
import { CartContext } from "./cartContext";
import { navMachine } from "./nav";
import { OrdersPage } from "./OrdersPage";
import { ShopPage } from "./ShopPage";
import { useCart } from "./useCart";

export default function App() {
  return (
    <CartContext.Provider>
      <Shell />
    </CartContext.Provider>
  );
}

function Shell() {
  const [nav, navSend] = useMachine(navMachine);
  const { shown, ctx } = useCart();
  const page = nav.value;
  return (
    <>
      <nav>
        <button data-testid="tab-shop" aria-pressed={page === "shop"} onClick={() => navSend({ type: "OPEN_SHOP" })}>
          shop
        </button>
        <button data-testid="tab-cart" aria-pressed={page === "cart"} onClick={() => navSend({ type: "OPEN_CART" })}>
          cart
        </button>
        <button data-testid="tab-orders" aria-pressed={page === "orders"} onClick={() => navSend({ type: "OPEN_ORDERS" })}>
          orders
        </button>
        <span data-testid="cart-count">{shown ? `cart (${shown.count})` : "cart"}</span>
      </nav>
      {ctx.changeError && <p data-testid="change-error">change error: {ctx.changeError.message}</p>}
      {page === "shop" && <ShopPage />}
      {page === "cart" && <CartPage />}
      {page === "orders" && <OrdersPage />}
    </>
  );
}
