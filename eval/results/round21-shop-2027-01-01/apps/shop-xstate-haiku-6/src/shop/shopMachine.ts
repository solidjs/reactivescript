import { assign, fromPromise, setup } from "xstate";
import { fetchProducts } from "../api";
import type { Aisle, Product } from "../api";
import { messageOf } from "../messageOf";

export type ShopContext = { aisle: Aisle; products: Product[]; error: string | null };

/** The shop page: the chosen aisle's products. Leaving the page stops it. */
export const shopMachine = setup({
  types: {
    context: {} as ShopContext,
    events: {} as { type: "chooseAisle"; aisle: Aisle } | { type: "retry" },
  },
  actors: {
    fetchProducts: fromPromise<Product[], Aisle>(({ input }) => fetchProducts(input)),
  },
}).createMachine({
  context: { aisle: "fruit", products: [], error: null },
  initial: "loading",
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
          actions: assign({ error: ({ event }) => messageOf(event.error) }),
        },
      },
    },
    loaded: {},
    failed: {
      on: { retry: { target: "loading" } },
    },
  },
  on: {
    chooseAisle: {
      target: ".loading",
      reenter: true,
      actions: assign({ aisle: ({ event }) => event.aisle }),
    },
  },
});
