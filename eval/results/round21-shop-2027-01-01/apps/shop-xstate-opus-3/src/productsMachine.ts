import { type ActorRefFrom, assign, fromPromise, setup } from "xstate";
import { type Aisle, type Product, fetchProducts } from "./api.js";
import { messageOf } from "./format";

/** The shop page: one aisle's products. */
export const productsMachine = setup({
  types: {
    context: {} as { aisle: Aisle; products: Product[]; error: string },
    events: {} as { type: "aisle"; aisle: Aisle } | { type: "retry" },
  },
  actors: {
    fetchProducts: fromPromise<Product[], { aisle: Aisle }>(({ input }) => fetchProducts(input.aisle)),
  },
}).createMachine({
  context: { aisle: "fruit", products: [], error: "" },
  on: {
    aisle: {
      guard: ({ context, event }) => event.aisle !== context.aisle,
      target: ".loading",
      actions: assign({ aisle: ({ event }) => event.aisle }),
    },
  },
  initial: "loading",
  states: {
    loading: {
      invoke: {
        src: "fetchProducts",
        input: ({ context }) => ({ aisle: context.aisle }),
        onDone: { target: "ready", actions: assign({ products: ({ event }) => event.output }) },
        onError: { target: "failed", actions: assign({ error: ({ event }) => messageOf(event.error) }) },
      },
    },
    ready: {},
    failed: { on: { retry: "loading" } },
  },
});

export type ProductsRef = ActorRefFrom<typeof productsMachine>;
