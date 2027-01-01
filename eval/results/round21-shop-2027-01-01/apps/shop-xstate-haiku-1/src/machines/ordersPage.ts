import { assign, fromPromise, setup } from "xstate";
import { fetchOrder, fetchOrders, type Line, type Order } from "../api.js";
import { errorMessage } from "../format";

export type OrderDetail = { id: number; lines: Line[] };

/**
 * The orders page: the list, and the order selected on it. Opening the page starts it again, nothing selected.
 * Cancelling and reordering are requests of the app, so they outlive this page.
 */
export const ordersPageMachine = setup({
  types: {
    context: {} as {
      orders: Order[];
      error: string | null;
      selected: number | null;
      detail: OrderDetail | null;
      detailError: string | null;
    },
    events: {} as { type: "SELECT"; id: number },
  },
  actors: {
    fetchOrders: fromPromise<Order[]>(() => fetchOrders()),
    fetchOrder: fromPromise<OrderDetail, number>(({ input }) => fetchOrder(input)),
  },
}).createMachine({
  id: "ordersPage",
  context: { orders: [], error: null, selected: null, detail: null, detailError: null },
  initial: "loading",
  states: {
    loading: {
      invoke: {
        src: "fetchOrders",
        onDone: { target: "loaded", actions: assign({ orders: ({ event }) => event.output }) },
        onError: { target: "failed", actions: assign({ error: ({ event }) => errorMessage(event.error) }) },
      },
    },
    failed: {},
    loaded: {
      initial: "idle",
      states: {
        idle: {},
        loadingDetail: {
          invoke: {
            src: "fetchOrder",
            input: ({ context }) => context.selected as number,
            onDone: {
              target: "loadedDetail",
              actions: assign({ detail: ({ event }) => event.output, detailError: null }),
            },
            onError: {
              target: "failedDetail",
              actions: assign({ detailError: ({ event }) => errorMessage(event.error) }),
            },
          },
        },
        loadedDetail: {},
        failedDetail: {},
      },
      on: {
        SELECT: {
          target: ".loadingDetail",
          reenter: true,
          actions: assign({ selected: ({ event }) => event.id, detail: null, detailError: null }),
        },
      },
    },
  },
});
