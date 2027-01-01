import { assign, fromPromise, sendParent, setup } from "xstate";
import { fetchOrder, fetchOrders, type Line, type Order } from "./api.js";
import { messageOf } from "./format";

/** What the orders page asks of the app: these requests outlive the page. */
export type OrderRequest =
  | { type: "order.cancel"; orderId: number }
  | { type: "order.reorder"; orderId: number; lines: Line[] };

type Context = {
  orders: Order[];
  /** orders placed since this page opened, which its list may not hold */
  placed: Order[];
  listError: string;
  selectedId: number | null;
  lines: Line[];
  linesError: string;
  /** the last declined cancel or reorder of the selected order */
  actionError: { kind: "cancel" | "reorder"; message: string } | null;
};

/** The orders page: the list, and the selected order's detail. Lives as long as the page is open. */
export const ordersMachine = setup({
  types: {
    context: {} as Context,
    events: {} as
      | { type: "select"; orderId: number }
      | { type: "cancel" }
      | { type: "reorder" }
      | { type: "action.declined"; kind: "cancel" | "reorder"; orderId: number; message: string }
      | { type: "order.placed"; order: Order },
  },
  actors: {
    fetchOrders: fromPromise<Order[]>(() => fetchOrders()),
    fetchOrder: fromPromise<{ id: number; lines: Line[] }, number>(({ input }) => fetchOrder(input)),
  },
}).createMachine({
  id: "orders",
  type: "parallel",
  context: {
    orders: [],
    placed: [],
    listError: "",
    selectedId: null,
    lines: [],
    linesError: "",
    actionError: null,
  },
  states: {
    list: {
      initial: "loading",
      on: { "order.placed": { actions: assign({ placed: ({ context, event }) => [event.order, ...context.placed] }) } },
      states: {
        loading: {
          invoke: {
            src: "fetchOrders",
            onDone: { target: "loaded", actions: assign({ orders: ({ event }) => event.output }) },
            onError: { target: "failed", actions: assign({ listError: ({ event }) => messageOf(event.error) }) },
          },
        },
        loaded: {},
        failed: {},
      },
    },
    detail: {
      initial: "none",
      on: {
        select: {
          guard: ({ context, event }) => event.orderId !== context.selectedId,
          // another order restarts the state, dropping the request in the air for the previous one
          target: ".loading",
          actions: assign({ selectedId: ({ event }) => event.orderId, actionError: null }),
        },
        cancel: {
          guard: ({ context }) => context.selectedId !== null,
          actions: [
            assign({ actionError: null }),
            sendParent(({ context }): OrderRequest => ({ type: "order.cancel", orderId: context.selectedId! })),
          ],
        },
        "action.declined": {
          guard: ({ context, event }) => event.orderId === context.selectedId,
          actions: assign({ actionError: ({ event }) => ({ kind: event.kind, message: event.message }) }),
        },
      },
      states: {
        none: {},
        loading: {
          invoke: {
            src: "fetchOrder",
            input: ({ context }) => context.selectedId!,
            onDone: { target: "loaded", actions: assign({ lines: ({ event }) => event.output.lines }) },
            onError: { target: "failed", actions: assign({ linesError: ({ event }) => messageOf(event.error) }) },
          },
        },
        loaded: {
          on: {
            reorder: {
              actions: [
                assign({ actionError: null }),
                sendParent(
                  ({ context }): OrderRequest => ({
                    type: "order.reorder",
                    orderId: context.selectedId!,
                    lines: context.lines,
                  }),
                ),
              ],
            },
          },
        },
        // selecting the order again asks for its lines again
        failed: {
          on: {
            select: {
              target: "loading",
              actions: assign({
                selectedId: ({ event }) => event.orderId,
                actionError: ({ context, event }) =>
                  event.orderId === context.selectedId ? context.actionError : null,
              }),
            },
          },
        },
      },
    },
  },
});
