import { assign, fromPromise, setup } from "xstate";
import { fetchProducts, type Aisle, type Product } from "./api.js";
import { messageOf } from "./format";

export const shopMachine = setup({
  types: {
    context: {} as { aisle: Aisle; products: Product[]; error: string | null },
    events: {} as { type: "aisle.choose"; aisle: Aisle } | { type: "retry" },
  },
  actors: {
    fetchProducts: fromPromise(({ input }: { input: { aisle: Aisle } }) => fetchProducts(input.aisle)),
  },
}).createMachine({
  id: "shop",
  context: { aisle: "fruit", products: [], error: null },
  initial: "loading",
  on: {
    // Entering `loading` anew drops the request of the aisle left behind.
    "aisle.choose": {
      guard: ({ context, event }) => event.aisle !== context.aisle,
      target: ".loading",
      actions: assign({ aisle: ({ event }) => event.aisle }),
    },
  },
  states: {
    loading: {
      invoke: {
        src: "fetchProducts",
        input: ({ context }) => ({ aisle: context.aisle }),
        onDone: { target: "ready", actions: assign({ products: ({ event }) => event.output }) },
        onError: { target: "failed", actions: assign({ error: ({ event }) => messageOf(event.error) }) },
      },
    },
    failed: { on: { retry: "loading" } },
    ready: {},
  },
});
