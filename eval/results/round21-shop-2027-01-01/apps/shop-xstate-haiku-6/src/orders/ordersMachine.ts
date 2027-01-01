import { assign, enqueueActions, fromPromise, sendParent, setup } from "xstate";
import { cancelOrder, fetchOrder, fetchOrders } from "../api";
import type { Line, Order } from "../api";
import { messageOf } from "../messageOf";

/** One cancel request in the air. It reports a decline to the orders page; an accepted cancel needs no report. */
const cancelMachine = setup({
  types: {
    input: {} as { orderId: number },
    context: {} as { orderId: number },
  },
  actors: {
    cancel: fromPromise<{ id: number; status: "cancelled" }, number>(({ input }) => cancelOrder(input)),
  },
}).createMachine({
  context: ({ input }) => input,
  initial: "sending",
  states: {
    sending: {
      invoke: {
        src: "cancel",
        input: ({ context }) => context.orderId,
        onDone: { target: "finished" },
        onError: {
          target: "finished",
          actions: sendParent(({ context, event }) => ({
            type: "cancel.declined",
            orderId: context.orderId,
            message: messageOf(event.error),
          })),
        },
      },
    },
    finished: { type: "final" },
  },
});

export type OrderFailure = { orderId: number; message: string };

export type OrdersContext = {
  orders: Order[];
  listError: string | null;
  selectedId: number | null;
  lines: Line[];
  detailError: string | null;
  cancelError: OrderFailure | null;
  reorderError: OrderFailure | null;
};

export type OrdersEvent =
  | { type: "select"; id: number }
  | { type: "cancel"; id: number }
  | { type: "cancel.declined"; orderId: number; message: string }
  | { type: "reorderRequested" }
  | { type: "reorder.declined"; orderId: number; message: string };

/** The orders page: the list, the selected order's lines, and its cancel. Leaving the page discards all of it. */
export const ordersMachine = setup({
  types: {
    context: {} as OrdersContext,
    events: {} as OrdersEvent,
  },
  actors: {
    fetchOrders: fromPromise<Order[]>(() => fetchOrders()),
    fetchOrder: fromPromise<{ id: number; lines: Line[] }, number | null>(({ input }) =>
      input === null ? Promise.reject(new Error("no order selected")) : fetchOrder(input),
    ),
    cancelMachine,
  },
}).createMachine({
  context: {
    orders: [],
    listError: null,
    selectedId: null,
    lines: [],
    detailError: null,
    cancelError: null,
    reorderError: null,
  },
  initial: "loadingList",
  states: {
    loadingList: {
      invoke: {
        src: "fetchOrders",
        onDone: {
          target: "list",
          actions: assign({ orders: ({ event }) => event.output }),
        },
        onError: {
          target: "listFailed",
          actions: assign({ listError: ({ event }) => messageOf(event.error) }),
        },
      },
    },
    listFailed: {},
    list: {
      initial: "nothingSelected",
      on: {
        select: {
          target: ".detail",
          reenter: true,
          actions: assign({
            selectedId: ({ event }) => event.id,
            lines: [],
            detailError: null,
            cancelError: null,
            reorderError: null,
          }),
        },
        cancel: {
          guard: ({ context, event }) => context.orders.find((o) => o.id === event.id)?.status === "placed",
          actions: enqueueActions(({ context, event, enqueue }) => {
            if (event.type !== "cancel") return;
            enqueue.assign({
              orders: context.orders.map((o) => (o.id === event.id ? { ...o, status: "cancelled" as const } : o)),
              cancelError: null,
            });
            enqueue.spawnChild("cancelMachine", { id: `cancel-${event.id}`, input: { orderId: event.id } });
          }),
        },
        "cancel.declined": {
          actions: assign({
            orders: ({ context, event }) =>
              context.orders.map((o) => (o.id === event.orderId ? { ...o, status: "placed" as const } : o)),
            cancelError: ({ event }) => ({ orderId: event.orderId, message: event.message }),
          }),
        },
        reorderRequested: {
          actions: assign({ reorderError: null }),
        },
        "reorder.declined": {
          actions: assign({
            reorderError: ({ event }) => ({ orderId: event.orderId, message: event.message }),
          }),
        },
      },
      states: {
        nothingSelected: {},
        detail: {
          initial: "loading",
          states: {
            loading: {
              invoke: {
                src: "fetchOrder",
                input: ({ context }) => context.selectedId,
                onDone: {
                  target: "loaded",
                  actions: assign({ lines: ({ event }) => event.output.lines }),
                },
                onError: {
                  target: "failed",
                  actions: assign({ detailError: ({ event }) => messageOf(event.error) }),
                },
              },
            },
            loaded: {},
            failed: {},
          },
        },
      },
    },
  },
});
