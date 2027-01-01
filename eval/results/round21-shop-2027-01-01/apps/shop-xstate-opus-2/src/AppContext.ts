import { createActorContext } from "@xstate/react";
import { appMachine } from "./appMachine";
import { shownCart } from "./cart";

export const AppContext = createActorContext(appMachine);

/** The cart as shown, and whether it can be changed now. */
export function useCart() {
  const app = AppContext.useSelector((snapshot) => snapshot);
  const { cart, writes } = app.context;
  return {
    cart,
    shown: cart && shownCart(cart, writes),
    canChange: app.matches({ cart: { ready: "open" } }),
    updating: writes.length > 0 || app.hasTag("stale"),
  };
}
