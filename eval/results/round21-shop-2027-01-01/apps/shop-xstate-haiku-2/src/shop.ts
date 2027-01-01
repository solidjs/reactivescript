// The shop page's own state: which aisle, and its product list. The page starts it again each time it opens.
import { assign, fromPromise, setup } from "xstate";
import { fetchProducts } from "./api.js";
import type { Aisle, Product } from "./api.js";
import { messageOf } from "./request";

type ShopEv = { type: "AISLE"; aisle: Aisle } | { type: "RETRY" };

export const shopMachine = setup({
  types: {
    context: {} as { aisle: Aisle; products: Product[]; error: string | null },
    events: {} as ShopEv,
  },
  actors: {
    loadProducts: fromPromise<Product[], { aisle: Aisle }>(({ input }) => fetchProducts(input.aisle)),
  },
}).createMachine({
  id: "shop",
  initial: "loading",
  context: { aisle: "fruit", products: [], error: null },
  states: {
    loading: {
      entry: assign({ error: null }),
      invoke: {
        src: "loadProducts",
        input: ({ context }) => ({ aisle: context.aisle }),
        onDone: { target: "loaded", actions: assign({ products: ({ event }) => event.output }) },
        onError: { target: "failed", actions: assign({ error: ({ event }) => messageOf(event.error) }) },
      },
      on: {
        AISLE: { target: "loading", reenter: true, actions: assign({ aisle: ({ event }) => event.aisle }) },
      },
    },
    loaded: {
      on: {
        AISLE: { target: "loading", actions: assign({ aisle: ({ event }) => event.aisle }) },
      },
    },
    failed: {
      on: {
        RETRY: { target: "loading" },
        AISLE: { target: "loading", actions: assign({ aisle: ({ event }) => event.aisle }) },
      },
    },
  },
});
