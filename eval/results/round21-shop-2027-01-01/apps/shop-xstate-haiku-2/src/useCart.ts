import { CartContext } from "./cartContext";
import { shownCart } from "./cart";

/** the app's cart as the screen shows it, and whether a change may be made now */
export function useCart() {
  const ref = CartContext.useActorRef();
  const status = CartContext.useSelector((s) => s.value);
  const ctx = CartContext.useSelector((s) => s.context);
  return { ref, status, ctx, shown: shownCart(ctx), canChange: status === "ready" };
}
