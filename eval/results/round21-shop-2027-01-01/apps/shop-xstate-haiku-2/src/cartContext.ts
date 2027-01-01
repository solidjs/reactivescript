import { createActorContext } from "@xstate/react";
import { cartMachine } from "./cart";

/** the one cart for the whole app: created when the app opens, kept across pages */
export const CartContext = createActorContext(cartMachine);
