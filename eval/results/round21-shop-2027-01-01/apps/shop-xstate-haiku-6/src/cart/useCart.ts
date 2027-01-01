import { createContext, useContext, useMemo } from "react";
import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import { cartMachine, viewOf } from "./cartMachine";

export type CartRef = ActorRefFrom<typeof cartMachine>;

export const CartContext = createContext<CartRef | null>(null);

export function useCartRef(): CartRef {
  const ref = useContext(CartContext);
  if (ref === null) throw new Error("useCartRef must be used inside the app's cart provider");
  return ref;
}

/** The app's cart as the screen shows it, and whether its buttons may change it. */
export function useCart() {
  const ref = useCartRef();
  const status = useSelector(ref, (s) => s.value);
  const ctx = useSelector(ref, (s) => s.context);
  const view = useMemo(() => viewOf(ctx), [ctx]);
  const canChange = view !== null && ctx.order.status !== "placing";
  return { ref, status, ctx, view, canChange };
}
