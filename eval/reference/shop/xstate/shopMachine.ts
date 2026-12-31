import { assign, fromPromise, setup } from "xstate";
import { fetchProducts, type Aisle, type Product } from "./api";
import { errorMessage } from "./mutation";

/** The shop page: one aisle's products. Choosing an aisle re-enters `loading`, which stops the old request. */
export const shopMachine = setup({
  types: {
    context: {} as { aisle: Aisle; products: Product[]; error: string },
    events: {} as { type: "aisle"; aisle: Aisle } | { type: "retry" },
  },
  actors: { fetchProducts: fromPromise(({ input }: { input: Aisle }) => fetchProducts(input)) },
}).createMachine({
  id: "shop",
  context: { aisle: "fruit", products: [], error: "" },
  initial: "loading",
  on: { aisle: { target: ".loading", reenter: true, actions: assign({ aisle: ({ event }) => event.aisle }) } },
  states: {
    loading: {
      invoke: {
        src: "fetchProducts",
        input: ({ context }) => context.aisle,
        onDone: { target: "ready", actions: assign({ products: ({ event }) => event.output }) },
        onError: { target: "failed", actions: assign({ error: ({ event }) => errorMessage(event.error) }) },
      },
    },
    failed: { on: { retry: "loading" } },
    ready: {},
  },
});
