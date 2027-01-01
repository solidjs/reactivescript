import { setup } from "xstate";

export type Page = "shop" | "cart" | "orders";

/** which of the three pages is open; leaving a page discards it */
export const navMachine = setup({
  types: {
    events: {} as { type: "goShop" } | { type: "goCart" } | { type: "goOrders" },
  },
}).createMachine({
  id: "nav",
  initial: "shop",
  states: {
    shop: { on: { goCart: "cart", goOrders: "orders" } },
    cart: { on: { goShop: "shop", goOrders: "orders" } },
    orders: { on: { goShop: "shop", goCart: "cart" } },
  },
});
