import { assign, fromPromise, setup } from "xstate";
import { fetchOrder, fetchOrders, type Line, type Order } from "./api.js";
import { afterAnswer, messageOf, type Decline } from "./cart";

/** The server's answer to a cancel or a reorder; `message` is set when it was declined. */
export type OrderAnswer = {
  type: "answered";
  kind: "cancel" | "reorder";
  order: number;
  id: number;
  lastId: number;
  message: string | null;
};

/** The orders page: lives while the page is open. Cancels and reorders outlive it, so the app machine sends them. */
export const ordersMachine = setup({
  types: {
    context: {} as {
      orders: Order[];
      listError: string;
      selected: number | null;
      lines: Line[];
      detailError: string;
      cancelError: Decline | null;
      reorderError: Decline | null;
    },
    events: {} as { type: "select"; order: number } | { type: "refresh" } | OrderAnswer,
  },
  actors: {
    loadOrders: fromPromise<Order[]>(() => fetchOrders()),
    loadOrder: fromPromise<{ id: number; lines: Line[] }, { order: number }>(({ input }) => fetchOrder(input.order)),
  },
}).createMachine({
  id: "orders",
  type: "parallel",
  context: {
    orders: [],
    listError: "",
    selected: null,
    lines: [],
    detailError: "",
    cancelError: null,
    reorderError: null,
  },
  states: {
    list: {
      initial: "loading",
      states: {
        loading: {
          invoke: {
            src: "loadOrders",
            onDone: { target: "ready", actions: assign({ orders: ({ event }) => event.output }) },
            onError: { target: "failed", actions: assign({ listError: ({ event }) => messageOf(event.error) }) },
          },
          on: { refresh: { target: "loading", reenter: true } },
        },
        failed: { on: { refresh: "loading" } },
        ready: {
          initial: "idle",
          on: { refresh: ".refreshing" },
          states: {
            idle: {},
            // the list on screen stays until the new one is here
            refreshing: {
              invoke: {
                src: "loadOrders",
                onDone: { target: "idle", actions: assign({ orders: ({ event }) => event.output }) },
                onError: "idle",
              },
            },
          },
        },
      },
    },
    detail: {
      initial: "none",
      on: {
        select: {
          guard: ({ context, event }) => event.order !== context.selected,
          target: ".loading",
          actions: assign({ selected: ({ event }) => event.order, cancelError: null, reorderError: null }),
        },
        answered: {
          actions: assign(({ context, event }) => {
            const cancelError = afterAnswer(context.cancelError, event.id);
            const reorderError = afterAnswer(context.reorderError, event.id);
            if (event.message === null || event.order !== context.selected) return { cancelError, reorderError };
            const decline = { message: event.message, after: event.lastId };
            return event.kind === "cancel" ? { cancelError: decline, reorderError } : { cancelError, reorderError: decline };
          }),
        },
      },
      states: {
        none: {},
        loading: {
          invoke: {
            src: "loadOrder",
            input: ({ context }) => ({ order: context.selected! }),
            onDone: { target: "ready", actions: assign({ lines: ({ event }) => event.output.lines }) },
            onError: { target: "failed", actions: assign({ detailError: ({ event }) => messageOf(event.error) }) },
          },
        },
        ready: {},
        // clicking the same order again asks again
        failed: {
          on: {
            select: [
              { guard: ({ context, event }) => event.order === context.selected, target: "loading" },
              {
                target: "loading",
                actions: assign({ selected: ({ event }) => event.order, cancelError: null, reorderError: null }),
              },
            ],
          },
        },
      },
    },
  },
});
