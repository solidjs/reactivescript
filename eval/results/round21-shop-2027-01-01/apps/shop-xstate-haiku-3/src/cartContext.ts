import { createContext, useContext } from "react";
import type { ActorRefFrom } from "xstate";
import type { cartMachine } from "./cart";

export type CartRef = ActorRefFrom<typeof cartMachine>;

export const CartContext = createContext<CartRef | null>(null);

/** the app's one cart, shared by every page */
export function useCartRef(): CartRef {
  const cart = useContext(CartContext);
  if (cart === null) throw new Error("useCartRef must be used inside the app");
  return cart;
}
