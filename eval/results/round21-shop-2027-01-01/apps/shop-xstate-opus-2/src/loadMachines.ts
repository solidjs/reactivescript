import { assign, fromPromise, setup } from "xstate";
import { fetchOrder, fetchOrders, fetchProducts } from "./api.js";
import type { Aisle } from "./api.js";
import { messageOf } from "./format";

/** Asks once when it starts, and again on `retry` after a failure. */
function createLoadMachine<Output, Input>(load: (input: Input) => Promise<Output>) {
  return setup({
    types: {
      context: {} as { input: Input; data: Output | null; error: string | null },
      events: {} as { type: "retry" },
      input: {} as Input,
    },
    actors: { load: fromPromise<Output, { value: Input }>(({ input }) => load(input.value)) },
  }).createMachine({
    context: ({ input }) => ({ input, data: null, error: null }),
    initial: "loading",
    states: {
      loading: {
        invoke: {
          src: "load",
          input: ({ context }) => ({ value: context.input }),
          onDone: { target: "loaded", actions: assign({ data: ({ event }) => event.output }) },
          onError: { target: "failed", actions: assign({ error: ({ event }) => messageOf(event.error) }) },
        },
      },
      loaded: {},
      failed: { on: { retry: "loading" } },
    },
  });
}

export const productsMachine = createLoadMachine(({ aisle }: { aisle: Aisle }) => fetchProducts(aisle));
export const ordersMachine = createLoadMachine((_: Record<string, never>) => fetchOrders());
export const orderMachine = createLoadMachine(({ id }: { id: number }) => fetchOrder(id));
