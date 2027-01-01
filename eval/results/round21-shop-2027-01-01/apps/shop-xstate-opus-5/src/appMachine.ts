import { setup } from "xstate";
import { cancellationsMachine, type CancellationsRef } from "./cancellationsMachine";
import { cartMachine, type CartRef } from "./cartMachine";

export type Page = "shop" | "cart" | "orders";

/** The open page, and the actors that live as long as the app does. */
export const appMachine = setup({
  types: {
    context: {} as { cartRef: CartRef; cancellationsRef: CancellationsRef },
    events: {} as { type: `open.${Page}` },
  },
  actors: { cart: cartMachine, cancellations: cancellationsMachine },
}).createMachine({
  id: "app",
  context: ({ spawn }) => ({
    cartRef: spawn("cart", { id: "cart" }),
    cancellationsRef: spawn("cancellations", { id: "cancellations" }),
  }),
  initial: "shop",
  on: { "open.shop": ".shop", "open.cart": ".cart", "open.orders": ".orders" },
  states: { shop: {}, cart: {}, orders: {} },
});
