import { assign, fromPromise, setup } from "xstate";
import { fetchProducts, type Aisle, type Product } from "./api.js";
import { messageOf } from "./format.js";

export type ShopContext = { aisle: Aisle; products: Product[] | null; error: string | null };
export type ShopEvent = { type: "pickAisle"; aisle: Aisle } | { type: "retry" };

/** The shop page's own product list. It lives as long as the shop page is open. */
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
  context: { aisle: "fruit", products: null, error: null },
  initial: "loading",
  on: {
    pickAisle: {
      guard: ({ context, event }) => event.aisle !== context.aisle,
      target: ".loading",
      reenter: true,
      actions: assign(({ event }) => ({ aisle: event.aisle, products: null, error: null })),
    },
  },
  states: {
    loading: {
      invoke: {
        src: "loadProducts",
        input: ({ context }) => context.aisle,
        onDone: { target: "loaded", actions: assign(({ event }) => ({ products: event.output })) },
        onError: { target: "failed", actions: assign(({ event }) => ({ error: messageOf(event.error) })) },
      },
    },
    loaded: {},
    failed: {
      on: { retry: { target: "loading", actions: assign({ error: null }) } },
    },
  },
});
