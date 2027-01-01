import { assign, fromPromise, setup } from "xstate";
import { fetchProducts, type Aisle, type Product } from "../api.js";
import { errorMessage } from "../format";

export type { Aisle };

/** the shop page: the products of one aisle. Opening the page starts it again. */
export const shopPageMachine = setup({
  types: {
    context: {} as { aisle: Aisle; products: Product[]; error: string | null },
    events: {} as { type: "AISLE"; aisle: Aisle } | { type: "RETRY" },
  },
  actors: {
    fetchProducts: fromPromise<Product[], Aisle>(({ input }) => fetchProducts(input)),
  },
}).createMachine({
  id: "shopPage",
  context: { aisle: "fruit", products: [], error: null },
  initial: "loading",
  on: {
    AISLE: {
      guard: ({ context, event }) => event.aisle !== context.aisle,
      target: ".loading",
      reenter: true,
      actions: assign({ aisle: ({ event }) => event.aisle }),
    },
  },
  states: {
    loading: {
      invoke: {
        src: "fetchProducts",
        input: ({ context }) => context.aisle,
        onDone: {
          target: "loaded",
          actions: assign({ products: ({ event }) => event.output, error: null }),
        },
        onError: {
          target: "failed",
          actions: assign({ error: ({ event }) => errorMessage(event.error) }),
        },
      },
    },
    loaded: {},
    failed: {
      on: { RETRY: "loading" },
    },
  },
});
