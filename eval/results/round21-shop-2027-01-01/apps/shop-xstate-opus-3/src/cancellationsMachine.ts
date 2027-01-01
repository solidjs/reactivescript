import { type ActorRefFrom, type SnapshotFrom, enqueueActions, fromCallback, setup } from "xstate";
import { cancelOrder } from "./api.js";
import { messageOf } from "./format";
import type { ActionRequest } from "./orderAction";

type Answer = { type: "answered"; orderId: number; error: string | null };

const actorId = (orderId: number) => `cancel-${orderId}`;

/**
 * The orders cancelled since the app opened. It outlives the orders page, so a list fetched while a cancel was in the
 * air does not bring the order back as placed.
 */
export const cancellationsMachine = setup({
  types: {
    context: {} as { pending: ActionRequest[]; cancelled: number[] },
    events: {} as { type: "cancel"; request: ActionRequest } | Answer,
  },
  actors: {
    cancelOrder: fromCallback<{ type: "none" }, { orderId: number }>(({ input: { orderId }, sendBack }) => {
      const answer = (error: string | null) => sendBack({ type: "answered", orderId, error } satisfies Answer);
      cancelOrder(orderId).then(() => answer(null), (error: unknown) => answer(messageOf(error)));
    }),
  },
}).createMachine({
  context: { pending: [], cancelled: [] },
  on: {
    cancel: {
      guard: ({ context, event }) => !isIn(context, event.request.orderId),
      actions: enqueueActions(({ context, event: { request }, enqueue }) => {
        enqueue.assign({ pending: [...context.pending, request] });
        enqueue.spawnChild("cancelOrder", { id: actorId(request.orderId), input: { orderId: request.orderId } });
      }),
    },
    answered: {
      actions: enqueueActions(({ context, event: { orderId, error }, enqueue }) => {
        enqueue.stopChild(actorId(orderId));
        enqueue.assign({
          pending: context.pending.filter(r => r.orderId !== orderId),
          cancelled: error === null ? [...context.cancelled, orderId] : context.cancelled,
        });
        const request = context.pending.find(r => r.orderId === orderId);
        if (!request) return;
        const { replyTo, ...made } = request;
        enqueue.sendTo(replyTo, { type: "action.answered", ...made, error });
      }),
    },
  },
});

function isIn(context: { pending: ActionRequest[]; cancelled: number[] }, orderId: number) {
  return context.cancelled.includes(orderId) || context.pending.some(r => r.orderId === orderId);
}

export type CancellationsRef = ActorRefFrom<typeof cancellationsMachine>;

/** whether the order shows as cancelled, whatever a fetched list says */
export const isCancelled = (snapshot: SnapshotFrom<typeof cancellationsMachine>, orderId: number) =>
  isIn(snapshot.context, orderId);
