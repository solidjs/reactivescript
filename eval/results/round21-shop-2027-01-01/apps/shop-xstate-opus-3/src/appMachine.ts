import { setup } from "xstate";
import { type CancellationsRef, cancellationsMachine } from "./cancellationsMachine";
import { type CartRef, cartMachine } from "./cartMachine";
import { ordersMachine } from "./ordersMachine";
import { productsMachine } from "./productsMachine";

export type Page = "shop" | "cart" | "orders";

/**
 * The open page, and the actors behind it. The cart and the cancellations live as long as the app; the shop and orders
 * pages' actors live as long as their page is open, so opening one again starts it afresh.
 */
export const appMachine = setup({
  types: {
    context: {} as { cart: CartRef; cancellations: CancellationsRef },
    events: {} as { type: "open.shop" } | { type: "open.cart" } | { type: "open.orders" },
    children: {} as { products: "products"; orders: "orders" },
  },
  actors: { cart: cartMachine, cancellations: cancellationsMachine, products: productsMachine, orders: ordersMachine },
}).createMachine({
  context: ({ spawn }) => ({
    cart: spawn("cart", { id: "cart" }),
    cancellations: spawn("cancellations", { id: "cancellations" }),
  }),
  initial: "shop",
  // each state takes only the other pages' tabs: a click on the open page's own tab leaves it as it is
  states: {
    shop: {
      invoke: { id: "products", src: "products" },
      on: { "open.cart": "cart", "open.orders": "orders" },
    },
    cart: { on: { "open.shop": "shop", "open.orders": "orders" } },
    orders: {
      invoke: { id: "orders", src: "orders", input: ({ context }) => context },
      on: { "open.shop": "shop", "open.cart": "cart" },
    },
  },
});
