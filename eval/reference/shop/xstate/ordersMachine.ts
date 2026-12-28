import { assign, enqueueActions, fromPromise, sendParent, setup, stopChild, type ActorRefFrom } from "xstate";
import { cancelOrder, fetchOrder, fetchOrders, type Line, type Order } from "./api";
import type { cartMachine, ReorderFailed } from "./cartMachine";
import { errorMessage, mutation, type MutationEvent } from "./mutation";

/**
 * One selected order's detail, spawned when it is selected and stopped when another is: its lines and the errors of
 * its cancel and reorder live and end with it, so an answer for the old selection has nowhere to land.
 */
export const detailMachine = setup({
  types: {
    context: {} as { id: number; lines: Line[]; error: string; cancelError: string; reorderError: string },
    input: {} as { id: number },
    events: {} as { type: "cancel" } | { type: "cancel.failed"; message: string } | { type: "reorder" } | ReorderFailed,
  },
  actors: {
    fetchOrder: fromPromise(({ input }: { input: number }) => fetchOrder(input)),
  },
}).createMachine({
  id: "detail",
  context: ({ input }) => ({ id: input.id, lines: [], error: "", cancelError: "", reorderError: "" }),
  type: "parallel",
  states: {
    lines: {
      initial: "loading",
      states: {
        loading: {
          invoke: {
            src: "fetchOrder",
            input: ({ context }) => context.id,
            onDone: { target: "ready", actions: assign({ lines: ({ event }) => event.output.lines }) },
            onError: { target: "failed", actions: assign({ error: ({ event }) => errorMessage(event.error) }) },
          },
        },
        failed: {},
        ready: {
          on: {
            reorder: {
              actions: [
                assign({ reorderError: "" }),
                enqueueActions(({ context, enqueue, self, system }) => {
                  const cart: ActorRefFrom<typeof cartMachine> = system.get("cart");
                  enqueue.sendTo(cart, { type: "change", change: { kind: "reorder", id: context.id, lines: context.lines }, replyTo: self });
                }),
              ],
            },
            "reorder.failed": { actions: assign({ reorderError: ({ event }) => event.message }) },
          },
        },
      },
    },
  },
  on: {
    cancel: { actions: [assign({ cancelError: "" }), sendParent(({ context }) => ({ type: "cancel", id: context.id }))] },
    "cancel.failed": { actions: assign({ cancelError: ({ event }) => event.message }) },
  },
});

type Cancel = { seq: number; id: number };
type OrdersEvent = { type: "select"; id: number } | { type: "cancel"; id: number } | MutationEvent<Cancel, unknown>;
const cancelId = (seq: number) => `cancel-${seq}`;

/**
 * The orders page. A cancel shows at once (`cancelling`) and stays shown until the list has been asked again; a
 * declined one goes back. Cancels outlive the selection that made them, so they are made here, not in the detail.
 */
export const ordersMachine = setup({
  types: {
    context: {} as { orders: Order[]; error: string; selected: number | null; seq: number; cancelling: Cancel[]; detail: ActorRefFrom<typeof detailMachine> | null },
    events: {} as OrdersEvent,
  },
  actors: { fetchOrders: fromPromise(() => fetchOrders()), detail: detailMachine, cancel: mutation((c: Cancel) => cancelOrder(c.id)) },
}).createMachine({
  id: "orders",
  context: { orders: [], error: "", selected: null, seq: 0, cancelling: [], detail: null },
  initial: "loading",
  states: {
    loading: {
      invoke: {
        src: "fetchOrders",
        onDone: { target: "ready", actions: assign({ orders: ({ event }) => event.output }) },
        onError: { target: "failed", actions: assign({ error: ({ event }) => errorMessage(event.error) }) },
      },
    },
    failed: {},
    ready: {
      initial: "idle",
      states: {
        idle: {},
        reloading: {
          invoke: {
            src: "fetchOrders",
            onDone: { target: "idle", actions: assign({ orders: ({ event }) => event.output }) },
            onError: { target: "idle" },
          },
        },
      },
      on: {
        select: {
          actions: [
            stopChild(({ context }) => context.detail ?? ""),
            assign({ selected: ({ event }) => event.id, detail: ({ spawn, event }) => spawn("detail", { input: { id: event.id } }) }),
          ],
        },
        cancel: {
          actions: enqueueActions(({ context, event, enqueue }) => {
            const c: Cancel = { seq: context.seq + 1, id: event.id };
            enqueue.assign({ seq: c.seq, cancelling: [...context.cancelling, c] });
            enqueue.spawnChild("cancel", { id: cancelId(c.seq), input: c });
          }),
        },
        // keep it shown cancelled until the list, asked again, says so
        "mutation.succeeded": {
          target: ".reloading",
          reenter: true,
          actions: [
            assign(({ context, event }) => ({
              orders: context.orders.map(o => (o.id === event.input.id ? { ...o, status: "cancelled" as const } : o)),
              cancelling: context.cancelling.filter(c => c.seq !== event.input.seq),
            })),
            stopChild(({ event }) => cancelId(event.input.seq)),
          ],
        },
        "mutation.failed": {
          actions: [
            enqueueActions(({ context, event, enqueue }) => {
              enqueue.assign({ cancelling: context.cancelling.filter(c => c.seq !== event.input.seq) });
              // the error is the detail's, while that order is still the one selected
              if (context.detail && context.selected === event.input.id) enqueue.sendTo(context.detail, { type: "cancel.failed", message: event.message });
            }),
            stopChild(({ event }) => cancelId(event.input.seq)),
          ],
        },
      },
    },
  },
});
