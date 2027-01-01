import { assign, fromPromise, setup } from "xstate";
import { fetchProducts, type Aisle, type Product } from "./api.js";
import { messageOf } from "./format";

export type ShopContext = { aisle: Aisle; products: Product[]; error: string | null };
export type ShopEvent = { type: "aisle"; aisle: Aisle } | { type: "retry" };

/** the shop page: the chosen aisle and its products; it starts again each time the page opens */
export const shopMachine = setup({
  types: {
    context: {} as ShopContext,
    events: {} as ShopEvent,
  },
  actors: {
    loadProducts: fromPromise<Product[], Aisle>(({ input }) => fetchProducts(input)),
  },
}).createMachine({
  id: "shop",
  context: { aisle: "fruit", products: [], error: null },
  initial: "loading",
  on: {
    aisle: {
      target: ".loading",
      reenter: true,
      actions: assign({ aisle: ({ event }) => event.aisle, products: [], error: null }),
    },
  },
  states: {
    loading: {
      invoke: {
        src: "loadProducts",
        input: ({ context }) => context.aisle,
        onDone: { target: "loaded", actions: assign({ products: ({ event }) => event.output, error: null }) },
        onError: { target: "failed", actions: assign({ error: ({ event }) => messageOf(event.error) }) },
      },
    },
    loaded: {},
    failed: {
      on: { retry: { target: "loading" } },
    },
  },
});
