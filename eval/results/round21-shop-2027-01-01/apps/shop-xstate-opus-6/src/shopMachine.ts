import { assign, fromPromise, setup } from "xstate";
import { fetchProducts, type Aisle, type Product } from "./api.js";
import { messageOf } from "./cart";

/** The shop page: lives while the page is open. */
export const shopMachine = setup({
  types: {
    context: {} as { aisle: Aisle; products: Product[]; error: string },
    events: {} as { type: "aisle.choose"; aisle: Aisle } | { type: "retry" },
  },
  actors: {
    loadProducts: fromPromise<Product[], { aisle: Aisle }>(({ input }) => fetchProducts(input.aisle)),
  },
}).createMachine({
  id: "shop",
  context: { aisle: "fruit", products: [], error: "" },
  initial: "loading",
  on: {
    "aisle.choose": {
      guard: ({ context, event }) => event.aisle !== context.aisle,
      target: ".loading",
      actions: assign({ aisle: ({ event }) => event.aisle }),
    },
  },
  states: {
    loading: {
      invoke: {
        src: "loadProducts",
        input: ({ context }) => ({ aisle: context.aisle }),
        onDone: { target: "ready", actions: assign({ products: ({ event }) => event.output }) },
        onError: { target: "failed", actions: assign({ error: ({ event }) => messageOf(event.error) }) },
      },
    },
    ready: {},
    failed: { on: { retry: "loading" } },
  },
});
