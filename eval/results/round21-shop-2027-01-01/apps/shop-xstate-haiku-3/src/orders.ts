import { assign, fromCallback, fromPromise, setup } from "xstate";
import { cancelOrder, fetchOrder, fetchOrders, type Line, type Order } from "./api.js";
import { messageOf } from "./format.js";

type Tagged = { orderId: number; message: string };

export type OrdersContext = {
  orders: Order[] | null;
  listError: string | null;
  selectedId: number | null;
  lines: Line[] | null;
  detailError: string | null;
  cancelError: Tagged | null;
  reorderError: Tagged | null;
  seq: number;
};

export type OrdersEvent =
  | { type: "select"; id: number }
  | { type: "cancel" }
  | { type: "cancelAccepted"; id: number }
  | { type: "cancelDeclined"; id: number; message: string }
  | { type: "reorderAccepted"; orderId: number }
  | { type: "reorderDeclined"; orderId: number; message: string };

const setStatus = (orders: Order[] | null, id: number, status: Order["status"]) =>
  orders?.map((o) => (o.id === id ? { ...o, status } : o)) ?? null;

/** sends a cancel to the server and reports its answer back to the orders page */
const cancelCallback = fromCallback<OrdersEvent, { id: number }>(({ input, sendBack }) => {
  cancelOrder(input.id).then(
    () => sendBack({ type: "cancelAccepted", id: input.id }),
    (error: unknown) => sendBack({ type: "cancelDeclined", id: input.id, message: messageOf(error) }),
  );
});

/**
 * The orders page. Its state lives as long as the page is open: the list, the selected order and its lines,
 * and the cancel and reorder answers. A reorder is a cart change, so the cart machine makes it and reports back.
 */
export const ordersMachine = setup({
  types: {
    context: {} as OrdersContext,
    events: {} as OrdersEvent,
  },
  actors: {
    loadOrders: fromPromise(() => fetchOrders()),
    loadOrder: fromPromise<{ id: number; lines: Line[] }, { id: number }>(({ input }) => fetchOrder(input.id)),
    cancelCallback,
  },
  guards: {
    selectedIsPlaced: ({ context }) =>
      context.orders?.find((o) => o.id === context.selectedId)?.status === "placed",
  },
}).createMachine({
  id: "orders",
  context: {
    orders: null,
    listError: null,
    selectedId: null,
    lines: null,
    detailError: null,
    cancelError: null,
    reorderError: null,
    seq: 0,
  },
  initial: "list",
  states: {
    list: {
      initial: "loading",
      states: {
        loading: {
          invoke: {
            src: "loadOrders",
            onDone: { target: "loaded", actions: assign(({ event }) => ({ orders: event.output })) },
            onError: { target: "failed", actions: assign(({ event }) => ({ listError: messageOf(event.error) })) },
          },
        },
        failed: {},
        loaded: {
          initial: "idle",
          on: {
            select: {
              target: ".detail.loading",
              reenter: true,
              actions: assign(({ event }) => ({
                selectedId: event.id,
                lines: null,
                detailError: null,
                cancelError: null,
                reorderError: null,
              })),
            },
            cancelAccepted: { actions: assign({ cancelError: null }) },
            cancelDeclined: {
              actions: assign(({ context, event }) => ({
                orders: setStatus(context.orders, event.id, "placed"),
                cancelError: { orderId: event.id, message: event.message },
              })),
            },
            reorderAccepted: { actions: assign({ reorderError: null }) },
            reorderDeclined: {
              actions: assign(({ event }) => ({ reorderError: { orderId: event.orderId, message: event.message } })),
            },
          },
          states: {
            idle: {},
            detail: {
              initial: "loading",
              states: {
                loading: {
                  invoke: {
                    src: "loadOrder",
                    input: ({ context }) => ({ id: context.selectedId ?? -1 }),
                    onDone: {
                      target: "shown",
                      actions: assign(({ event }) => ({ lines: event.output.lines })),
                    },
                    onError: {
                      target: "failed",
                      actions: assign(({ event }) => ({ detailError: messageOf(event.error) })),
                    },
                  },
                },
                shown: {
                  on: {
                    cancel: {
                      guard: "selectedIsPlaced",
                      actions: assign(({ context, spawn }) => {
                        const id = context.selectedId ?? -1;
                        spawn("cancelCallback", { id: `cancel-${context.seq}`, input: { id } });
                        return {
                          orders: setStatus(context.orders, id, "cancelled"),
                          seq: context.seq + 1,
                        };
                      }),
                    },
                  },
                },
                failed: {},
              },
            },
          },
        },
      },
    },
  },
});
