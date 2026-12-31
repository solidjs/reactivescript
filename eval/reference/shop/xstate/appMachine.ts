import { setup } from "xstate";
import { createActorContext } from "@xstate/react";
import { cartMachine } from "./cartMachine";
import { shopMachine } from "./shopMachine";
import { ordersMachine } from "./ordersMachine";

/**
 * The app: the cart, invoked for as long as the app runs, and one page at a time. The shop and orders pages are actors
 * invoked while their tab is open; leaving one stops it, and with it every request it has in flight. The cart page is
 * a view of the cart actor.
 */
export const appMachine = setup({
  types: {
    events: {} as { type: "tab.shop" } | { type: "tab.cart" } | { type: "tab.orders" },
    children: {} as { cart: "cart"; shop: "shopPage"; orders: "ordersPage" },
  },
  actors: { cart: cartMachine, shopPage: shopMachine, ordersPage: ordersMachine },
}).createMachine({
  id: "app",
  invoke: { id: "cart", systemId: "cart", src: "cart" },
  initial: "shop",
  on: { "tab.shop": ".shop", "tab.cart": ".cart", "tab.orders": ".orders" },
  states: {
    shop: { invoke: { id: "shop", src: "shopPage" } },
    cart: {},
    orders: { invoke: { id: "orders", src: "ordersPage" } },
  },
});

export const AppActor = createActorContext(appMachine);
