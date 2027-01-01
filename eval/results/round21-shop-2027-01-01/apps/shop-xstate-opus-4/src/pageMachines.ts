import { assign, fromPromise, setup } from "xstate";
import * as api from "./api.js";
import type { Aisle, Line, Order, Product } from "./api.js";
import { messageOf } from "./cart";

/** The shop page: the chosen aisle and its products. Choosing another aisle drops the request for the last one. */
export const productsMachine = setup({
  types: {
    context: {} as { aisle: Aisle; products: Product[]; error: string },
    events: {} as { type: "choose"; aisle: Aisle } | { type: "retry" },
  },
  actors: { fetchProducts: fromPromise(({ input }: { input: Aisle }) => api.fetchProducts(input)) },
}).createMachine({
  id: "products",
  context: { aisle: "fruit", products: [], error: "" },
  initial: "loading",
  on: {
    choose: {
      guard: ({ context, event }) => context.aisle !== event.aisle,
      target: ".loading",
      actions: assign({ aisle: ({ event }) => event.aisle }),
    },
  },
  states: {
    loading: {
      invoke: {
        src: "fetchProducts",
        input: ({ context }) => context.aisle,
        onDone: { target: "ready", actions: assign({ products: ({ event }) => event.output }) },
        onError: { target: "failed", actions: assign({ error: ({ event }) => messageOf(event.error) }) },
      },
    },
    ready: {},
    failed: { on: { retry: "loading" } },
  },
});

/** The orders page's list. `refresh` asks again, keeping a list that is already on screen. */
export const ordersMachine = setup({
  types: {
    context: {} as { orders: Order[]; error: string },
    events: {} as { type: "refresh" },
  },
  actors: { fetchOrders: fromPromise(() => api.fetchOrders()) },
}).createMachine({
  id: "orders",
  context: { orders: [], error: "" },
  initial: "loading",
  states: {
    loading: {
      on: { refresh: { target: "loading", reenter: true } },
      invoke: {
        src: "fetchOrders",
        onDone: { target: "ready", actions: assign({ orders: ({ event }) => event.output }) },
        onError: { target: "failed", actions: assign({ error: ({ event }) => messageOf(event.error) }) },
      },
    },
    failed: { on: { refresh: "loading" } },
    ready: {
      initial: "idle",
      on: { refresh: ".refreshing" },
      states: {
        idle: {},
        refreshing: {
          invoke: {
            src: "fetchOrders",
            onDone: { target: "idle", actions: assign({ orders: ({ event }) => event.output }) },
            onError: "idle",
          },
        },
      },
    },
  },
});

/** One order's lines. */
export const orderLinesMachine = setup({
  types: {
    context: {} as { id: number; lines: Line[]; error: string },
    input: {} as { id: number },
    events: {} as { type: "retry" },
  },
  actors: { fetchOrder: fromPromise(({ input }: { input: number }) => api.fetchOrder(input)) },
}).createMachine({
  id: "orderLines",
  context: ({ input }) => ({ id: input.id, lines: [], error: "" }),
  initial: "loading",
  states: {
    loading: {
      invoke: {
        src: "fetchOrder",
        input: ({ context }) => context.id,
        onDone: { target: "ready", actions: assign({ lines: ({ event }) => event.output.lines }) },
        onError: { target: "failed", actions: assign({ error: ({ event }) => messageOf(event.error) }) },
      },
    },
    ready: {},
    failed: { on: { retry: "loading" } },
  },
});
