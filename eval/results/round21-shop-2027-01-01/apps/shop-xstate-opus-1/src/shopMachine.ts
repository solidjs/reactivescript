import { assign, fromPromise, setup } from "xstate";
import { fetchProducts, type Aisle, type Product } from "./api.js";
import { messageOf } from "./format";

/** The shop page: one aisle's products. Lives as long as the page is open. */
export const shopMachine = setup({
  types: {
    context: {} as { aisle: Aisle; products: Product[]; error: string },
    events: {} as { type: "aisle.choose"; aisle: Aisle } | { type: "retry" },
  },
  actors: {
    fetchProducts: fromPromise<Product[], Aisle>(({ input }) => fetchProducts(input)),
  },
}).createMachine({
  id: "shop",
  context: { aisle: "fruit", products: [], error: "" },
  initial: "loading",
  on: {
    "aisle.choose": {
      guard: ({ context, event }) => event.aisle !== context.aisle,
      // another aisle restarts the state, dropping the request in the air for the previous one
      target: ".loading",
      actions: assign({ aisle: ({ event }) => event.aisle }),
    },
  },
  states: {
    loading: {
      invoke: {
        src: "fetchProducts",
        input: ({ context }) => context.aisle,
        onDone: { target: "loaded", actions: assign({ products: ({ event }) => event.output }) },
        onError: { target: "failed", actions: assign({ error: ({ event }) => messageOf(event.error) }) },
      },
    },
    loaded: {},
    failed: { on: { retry: "loading" } },
  },
});
