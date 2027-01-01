import { assign, emit, enqueueActions, fromCallback, setup, type ActorRefFrom } from "xstate";
import { cancelOrder } from "./api.js";
import { messageOf } from "./format";

type Answer = { type: "cancel.accepted"; orderId: number } | { type: "cancel.declined"; orderId: number; message: string };

/**
 * The orders cancelled since the app opened, unanswered cancellations included. It outlives the orders page, so a list
 * the server worked out before it handled a cancellation does not bring the order back as placed.
 */
export const cancellationsMachine = setup({
  types: {
    context: {} as { cancelled: number[] },
    events: {} as Answer | { type: "cancel"; orderId: number },
    emitted: {} as { type: "cancel.declined"; orderId: number; message: string },
  },
  actors: {
    cancelOrder: fromCallback<{ type: "none" }, { orderId: number }>(({ input: { orderId }, sendBack }) => {
      const answer = (event: Answer) => sendBack(event);
      cancelOrder(orderId).then(
        () => answer({ type: "cancel.accepted", orderId }),
        (error: unknown) => answer({ type: "cancel.declined", orderId, message: messageOf(error) }),
      );
    }),
  },
}).createMachine({
  id: "cancellations",
  context: { cancelled: [] },
  on: {
    cancel: {
      guard: ({ context, event }) => !context.cancelled.includes(event.orderId),
      actions: enqueueActions(({ context, event: { orderId }, enqueue }) => {
        enqueue.assign({ cancelled: [...context.cancelled, orderId] });
        enqueue.spawnChild("cancelOrder", { id: `cancel-${orderId}`, input: { orderId } });
      }),
    },
    "cancel.accepted": {
      actions: enqueueActions(({ event, enqueue }) => enqueue.stopChild(`cancel-${event.orderId}`)),
    },
    "cancel.declined": {
      actions: [
        assign({ cancelled: ({ context, event }) => context.cancelled.filter(id => id !== event.orderId) }),
        enqueueActions(({ event, enqueue }) => enqueue.stopChild(`cancel-${event.orderId}`)),
        emit(({ event }) => event),
      ],
    },
  },
});

export type CancellationsRef = ActorRefFrom<typeof cancellationsMachine>;
