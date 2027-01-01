// The orders page's own state: the list, the selected order and its lines, cancels in the air, and the errors
// for the selected order. Reorders are written through the app's cart; the cart reports each reorder's answer.
import { assign, fromPromise, setup } from "xstate";
import { cancelOrder, fetchOrder, fetchOrders } from "./api.js";
import type { Line, Order } from "./api.js";
import { messageOf, requestOp } from "./request";

type OrdersCtx = {
  orders: Order[];
  listError: string | null;
  selected: number | null;
  lines: Line[];
  detailError: string | null;
  cancelError: string | null;
  reorderError: string | null;
  made: number;
};

type OrdersEv =
  | { type: "SELECT"; id: number }
  | { type: "CANCEL" }
  | { type: "REORDER_SETTLED"; orderId: number; ok: boolean; message: string | null }
  | { type: "answered"; seq: number; ok: boolean; message?: string; tag: { orderId: number } | null };

function setStatus(orders: Order[], id: number, status: Order["status"]): Order[] {
  return orders.map((o) => (o.id === id ? { ...o, status } : o));
}

export const ordersMachine = setup({
  types: {
    context: {} as OrdersCtx,
    events: {} as OrdersEv,
  },
  actors: {
    loadOrders: fromPromise<Order[]>(() => fetchOrders()),
    loadOrder: fromPromise<{ id: number; lines: Line[] }, { id: number | null }>(async ({ input }) => {
      if (input.id === null) throw new Error("no order selected");
      return fetchOrder(input.id);
    }),
    requestOp,
  },
}).createMachine({
  id: "orders",
  type: "parallel",
  context: {
    orders: [],
    listError: null,
    selected: null,
    lines: [],
    detailError: null,
    cancelError: null,
    reorderError: null,
    made: 0,
  },
  on: {
    CANCEL: {
      actions: assign(({ context, spawn }) => {
        const order = context.orders.find((o) => o.id === context.selected);
        if (!order || order.status !== "placed") return {};
        const seq = context.made + 1;
        spawn("requestOp", {
          id: `cancel-${seq}`,
          input: { seq, run: () => cancelOrder(order.id), tag: { orderId: order.id } },
        });
        // shown as cancelled at once; a decline puts it back
        return { made: seq, orders: setStatus(context.orders, order.id, "cancelled") };
      }),
    },
    answered: {
      actions: assign(({ context, event }) => {
        if (!event.tag) return {};
        if (event.ok) return { cancelError: null };
        return {
          orders: setStatus(context.orders, event.tag.orderId, "placed"),
          cancelError: event.tag.orderId === context.selected ? (event.message ?? "") : context.cancelError,
        };
      }),
    },
    REORDER_SETTLED: {
      actions: assign(({ context, event }) => {
        if (event.ok) return { reorderError: null };
        return event.orderId === context.selected ? { reorderError: event.message ?? "" } : {};
      }),
    },
  },
  states: {
    list: {
      initial: "loading",
      states: {
        loading: {
          invoke: {
            src: "loadOrders",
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
        SELECT: {
          target: ".loading",
          actions: assign({
            selected: ({ event }) => event.id,
            lines: [],
            detailError: null,
            cancelError: null,
            reorderError: null,
          }),
        },
      },
      states: {
        none: {},
        loading: {
          invoke: {
            src: "loadOrder",
            input: ({ context }) => ({ id: context.selected }),
            onDone: { target: "loaded", actions: assign({ lines: ({ event }) => event.output.lines }) },
            onError: { target: "failed", actions: assign({ detailError: ({ event }) => messageOf(event.error) }) },
          },
        },
        loaded: {},
        failed: {},
      },
    },
  },
});
