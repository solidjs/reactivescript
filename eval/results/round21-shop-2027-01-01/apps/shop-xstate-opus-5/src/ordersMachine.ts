import { assign, enqueueActions, fromCallback, fromPromise, setup } from "xstate";
import { fetchOrder, fetchOrders, type Line, type Order } from "./api.js";
import type { CancellationsRef } from "./cancellationsMachine";
import type { CartRef } from "./cartMachine";
import { messageOf } from "./format";

type Refs = { cartRef: CartRef; cancellationsRef: CancellationsRef };
type Declined = { type: "cancel.declined" | "reorder.declined"; orderId: number; message: string };

export const ordersMachine = setup({
  types: {
    input: {} as Refs,
    context: {} as Refs & {
      orders: Order[];
      ordersError: string | null;
      selectedId: number | null;
      lines: Line[];
      linesError: string | null;
      cancelError: string | null;
      reorderError: string | null;
    },
    events: {} as Declined | { type: "select"; orderId: number } | { type: "cancel" } | { type: "reorder" },
  },
  actors: {
    fetchOrders: fromPromise(() => fetchOrders()),
    fetchOrder: fromPromise(({ input }: { input: { orderId: number | null } }) => {
      if (input.orderId === null) throw new Error("no order selected");
      return fetchOrder(input.orderId);
    }),
    listenForDeclines: fromCallback<{ type: "none" }, Refs>(({ input, sendBack }) => {
      const pass = (event: Declined) => sendBack(event);
      const subscriptions = [
        input.cancellationsRef.on("cancel.declined", pass),
        input.cartRef.on("reorder.declined", pass),
      ];
      return () => subscriptions.forEach(s => s.unsubscribe());
    }),
  },
  guards: {
    isSelected: ({ context }, orderId: number) => context.selectedId === orderId,
  },
  actions: {
    clearErrors: assign({ cancelError: null, reorderError: null }),
  },
}).createMachine({
  id: "orders",
  context: ({ input }) => ({
    ...input,
    orders: [],
    ordersError: null,
    selectedId: null,
    lines: [],
    linesError: null,
    cancelError: null,
    reorderError: null,
  }),
  type: "parallel",
  invoke: { src: "listenForDeclines", input: ({ context }) => context },
  on: {
    // An error shows only beside the order it is about.
    "cancel.declined": {
      guard: { type: "isSelected", params: ({ event }) => event.orderId },
      actions: assign({ cancelError: ({ event }) => event.message }),
    },
    "reorder.declined": {
      guard: { type: "isSelected", params: ({ event }) => event.orderId },
      actions: assign({ reorderError: ({ event }) => event.message }),
    },
  },
  states: {
    list: {
      initial: "loading",
      states: {
        loading: {
          invoke: {
            src: "fetchOrders",
            onDone: { target: "ready", actions: assign({ orders: ({ event }) => event.output }) },
            onError: { target: "failed", actions: assign({ ordersError: ({ event }) => messageOf(event.error) }) },
          },
        },
        failed: {},
        ready: {},
      },
    },
    detail: {
      initial: "none",
      on: {
        // Entering `loading` anew drops the request of the order left behind.
        select: {
          guard: ({ context, event }) => event.orderId !== context.selectedId,
          target: ".loading",
          actions: ["clearErrors", assign({ selectedId: ({ event }) => event.orderId })],
        },
        cancel: {
          actions: [
            "clearErrors",
            enqueueActions(({ context, enqueue }) => {
              if (context.selectedId === null) return;
              enqueue.sendTo(context.cancellationsRef, { type: "cancel", orderId: context.selectedId });
            }),
          ],
        },
      },
      states: {
        none: {},
        loading: {
          invoke: {
            src: "fetchOrder",
            input: ({ context }) => ({ orderId: context.selectedId }),
            onDone: { target: "ready", actions: assign({ lines: ({ event }) => event.output.lines }) },
            onError: { target: "failed", actions: assign({ linesError: ({ event }) => messageOf(event.error) }) },
          },
        },
        // Clicking the order again asks again.
        failed: { on: { select: { target: "loading", actions: ["clearErrors", assign({ selectedId: ({ event }) => event.orderId })] } } },
        ready: {
          on: {
            reorder: {
              actions: [
                "clearErrors",
                enqueueActions(({ context, enqueue }) => {
                  if (context.selectedId === null) return;
                  enqueue.sendTo(context.cartRef, {
                    type: "order.again",
                    orderId: context.selectedId,
                    lines: context.lines,
                  });
                }),
              ],
            },
          },
        },
      },
    },
  },
});
