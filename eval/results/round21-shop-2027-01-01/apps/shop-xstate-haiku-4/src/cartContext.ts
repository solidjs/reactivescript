import { createContext, useContext } from "react";
import type { ActorRefFrom } from "xstate";
import type { cartMachine } from "./cartMachine";

export type CartRef = ActorRefFrom<typeof cartMachine>;

/** the app's one cart, started when the app opens */
export const CartContext = createContext<CartRef | null>(null);

export function useCartRef(): CartRef {
  const cart = useContext(CartContext);
  if (cart === null) throw new Error("useCartRef must be used inside the cart provider");
  return cart;
}
