// Which page is open. Leaving a page unmounts it, which discards that page's own state.
import { createMachine } from "xstate";

export const navMachine = createMachine({
  id: "nav",
  initial: "shop",
  states: { shop: {}, cart: {}, orders: {} },
  on: {
    OPEN_SHOP: { target: ".shop" },
    OPEN_CART: { target: ".cart" },
    OPEN_ORDERS: { target: ".orders" },
  },
});
