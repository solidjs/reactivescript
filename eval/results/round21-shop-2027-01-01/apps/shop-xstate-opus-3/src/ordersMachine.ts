import { type ActorRefFrom, assign, enqueueActions, fromPromise, setup } from "xstate";
import { type Line, type Order, fetchOrder, fetchOrders } from "./api.js";
import type { CancellationsRef } from "./cancellationsMachine";
import type { CartRef } from "./cartMachine";
import { type Failure, afterAnswer } from "./failure";
import { messageOf } from "./format";
import type { ActionAnswered } from "./orderAction";

type Input = { cart: CartRef; cancellations: CancellationsRef };

/** The orders page: the list, the selected order, and the errors of what was asked for it. */
export const ordersMachine = setup({
  types: {
    input: {} as Input,
    context: {} as Input & {
      orders: Order[];
      listError: string;
      selectedId: number | null;
      lines: Line[];
      detailError: string;
      lastId: number;
      cancelError: Failure;
      reorderError: Failure;
    },
    events: {} as { type: "select"; id: number } | { type: "cancel" } | { type: "reorder" } | ActionAnswered,
  },
  actors: {
    fetchOrders: fromPromise(() => fetchOrders()),
    fetchOrder: fromPromise<{ id: number; lines: Line[] }, { id: number }>(({ input }) => fetchOrder(input.id)),
  },
}).createMachine({
  context: ({ input }) => ({
    ...input, orders: [], listError: "", selectedId: null, lines: [], detailError: "",
    lastId: 0, cancelError: null, reorderError: null,
  }),
  type: "parallel",
  states: {
    list: {
      initial: "loading",
      states: {
        loading: {
          invoke: {
            src: "fetchOrders",
            onDone: { target: "ready", actions: assign({ orders: ({ event }) => event.output }) },
            onError: { target: "failed", actions: assign({ listError: ({ event }) => messageOf(event.error) }) },
          },
        },
        ready: {},
        failed: {},
      },
    },
    detail: {
      initial: "none",
      on: {
        select: {
          guard: ({ context, event }) => event.id !== context.selectedId,
          target: ".loading",
          actions: assign({ selectedId: ({ event }) => event.id, cancelError: null, reorderError: null }),
        },
        cancel: {
          guard: ({ context }) => context.selectedId !== null,
          actions: enqueueActions(({ context, self, enqueue }) => {
            if (context.selectedId === null) return;
            const id = context.lastId + 1;
            enqueue.assign({ lastId: id });
            enqueue.sendTo(context.cancellations, {
              type: "cancel",
              request: { action: "cancel", orderId: context.selectedId, id, replyTo: self },
            });
          }),
        },
        "action.answered": {
          // An answer about an order that is no longer selected has nothing to say beside this one.
          guard: ({ context, event }) => event.orderId === context.selectedId,
          actions: assign(({ context, event: { action, id, error } }) => {
            const failure = error === null ? null : { message: error, at: context.lastId };
            return {
              cancelError: (action === "cancel" && failure) || afterAnswer(context.cancelError, id),
              reorderError: (action === "reorder" && failure) || afterAnswer(context.reorderError, id),
            };
          }),
        },
      },
      states: {
        none: {},
        loading: {
          invoke: {
            src: "fetchOrder",
            input: ({ context }) => ({ id: context.selectedId! }),
            onDone: { target: "ready", actions: assign({ lines: ({ event }) => event.output.lines }) },
            onError: { target: "failed", actions: assign({ detailError: ({ event }) => messageOf(event.error) }) },
          },
        },
        ready: {
          on: {
            reorder: {
              actions: enqueueActions(({ context, self, enqueue }) => {
                if (context.selectedId === null) return;
                const id = context.lastId + 1;
                enqueue.assign({ lastId: id });
                enqueue.sendTo(context.cart, {
                  type: "change",
                  intent: {
                    kind: "reorder",
                    lines: context.lines,
                    request: { action: "reorder", orderId: context.selectedId, id, replyTo: self },
                  },
                });
              }),
            },
          },
        },
        // selecting the order again asks again
        failed: {
          on: {
            select: {
              target: "loading",
              actions: assign(({ context, event }) =>
                event.id === context.selectedId ? {} : { selectedId: event.id, cancelError: null, reorderError: null }),
            },
          },
        },
      },
    },
  },
});

export type OrdersRef = ActorRefFrom<typeof ordersMachine>;
