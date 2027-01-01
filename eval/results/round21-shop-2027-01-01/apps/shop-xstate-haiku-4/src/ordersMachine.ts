import { assign, fromPromise, setup, type SnapshotFrom } from "xstate";
import { cancelOrder, fetchOrder, fetchOrders, type Line, type Order } from "./api.js";
import { messageOf } from "./format";
import type { ReorderAnswered } from "./cartMachine";

export type Detail = { id: number; lines: Line[] };

export type OrdersContext = {
  orders: Order[];
  listError: string | null;
  selected: number | null;
  detail: Detail | null;
  detailError: string | null;
  cancelError: string | null;
  reorderError: string | null;
  cancels: number[];
};

export type OrdersEvent =
  | { type: "select"; id: number }
  | { type: "cancel"; id: number }
  | ReorderAnswered;

const withStatus = (orders: Order[], id: number, status: Order["status"]): Order[] =>
  orders.map(o => (o.id === id ? { ...o, status } : o));

/** the orders page: its list, the selected order, and cancels (which are sent one at a time) */
export const ordersMachine = setup({
  types: {
    context: {} as OrdersContext,
    events: {} as OrdersEvent,
  },
  actors: {
    loadOrders: fromPromise<Order[]>(() => fetchOrders()),
    loadOrder: fromPromise<Detail, number>(({ input }) => fetchOrder(input)),
    cancelOne: fromPromise<{ id: number; status: "cancelled" }, number>(({ input }) => cancelOrder(input)),
  },
  actions: {
    // the order shows cancelled at once; its cancel is sent after the ones before it
    queueCancel: assign(({ context, event }) =>
      event.type === "cancel"
        ? { cancels: [...context.cancels, event.id], orders: withStatus(context.orders, event.id, "cancelled") }
        : {},
    ),
    select: assign(({ event }) =>
      event.type === "select"
        ? { selected: event.id, detail: null, detailError: null, cancelError: null, reorderError: null }
        : {},
    ),
  },
  guards: {
    hasCancels: ({ context }) => context.cancels.length > 0,
    canCancel: ({ context, event }) =>
      event.type === "cancel" && context.orders.some(o => o.id === event.id && o.status === "placed"),
  },
}).createMachine({
  id: "orders",
  type: "parallel",
  context: {
    orders: [],
    listError: null,
    selected: null,
    detail: null,
    detailError: null,
    cancelError: null,
    reorderError: null,
    cancels: [],
  },
  on: {
    // a reorder from the cart: its error shows only beside the order it was for, and a later accepted one clears it
    reorderAnswered: {
      actions: assign(({ context, event }) => {
        if (event.error === null) return { reorderError: null };
        return event.orderId === context.selected ? { reorderError: event.error } : {};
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
    selection: {
      initial: "none",
      states: {
        // `select` is on each state, as a sibling transition: a transition from this region's parent would
        // re-enter the whole parallel machine (and refetch the list)
        none: { on: { select: { target: "loading", actions: "select" } } },
        loading: {
          on: { select: { target: "loading", reenter: true, actions: "select" } },
          invoke: {
            src: "loadOrder",
            input: ({ context }) => context.selected ?? 0,
            onDone: { target: "loaded", actions: assign({ detail: ({ event }) => event.output }) },
            onError: { target: "failed", actions: assign({ detailError: ({ event }) => messageOf(event.error) }) },
          },
        },
        loaded: { on: { select: { target: "loading", actions: "select" } } },
        failed: { on: { select: { target: "loading", actions: "select" } } },
      },
    },
    cancels: {
      initial: "idle",
      states: {
        idle: {
          always: { guard: "hasCancels", target: "sending" },
          on: {
            cancel: {
              guard: "canCancel",
              target: "sending",
              actions: "queueCancel",
            },
          },
        },
        sending: {
          invoke: {
            src: "cancelOne",
            input: ({ context }) => context.cancels[0],
            onDone: {
              target: "idle",
              actions: assign(({ context }) => ({ cancels: context.cancels.slice(1), cancelError: null })),
            },
            onError: {
              target: "idle",
              actions: assign(({ context, event }) => {
                const id = context.cancels[0];
                return {
                  cancels: context.cancels.slice(1),
                  orders: withStatus(context.orders, id, "placed"),
                  cancelError: id === context.selected ? messageOf(event.error) : context.cancelError,
                };
              }),
            },
          },
          on: {
            cancel: {
              guard: "canCancel",
              actions: "queueCancel",
            },
          },
        },
      },
    },
  },
});

export type OrdersSnapshot = SnapshotFrom<typeof ordersMachine>;

export const listOf = (s: OrdersSnapshot): "loading" | "loaded" | "failed" =>
  s.matches({ list: "loading" }) ? "loading" : s.matches({ list: "failed" }) ? "failed" : "loaded";

export const detailOf = (s: OrdersSnapshot): "none" | "loading" | "loaded" | "failed" =>
  s.matches({ selection: "loading" })
    ? "loading"
    : s.matches({ selection: "loaded" })
      ? "loaded"
      : s.matches({ selection: "failed" })
        ? "failed"
        : "none";
