import { assertEvent, assign, enqueueActions, fromPromise, setup } from "xstate";
import * as api from "../api.js";
import { errorMessage, settledOf, without, type Outcome } from "../util.js";

export type Archived = { id: number; title: string };
type RestoreOp = { id: number; index: number; row: Archived };

type ArchiveContext = {
  items: Archived[];
  error?: string;
  restoreError?: string;
  ops: Record<string, RestoreOp>;
  seq: number;
};

function settleRestore(context: ArchiveContext, actorId: string, outcome: Outcome): Partial<ArchiveContext> {
  const op = context.ops[actorId];
  if (!op) return {};
  const ops = without(context.ops, actorId);
  if (outcome.ok) return { ops };
  // Declined: the row goes back where it was.
  const items = [...context.items];
  items.splice(Math.min(op.index, items.length), 0, op.row);
  return { ops, items, restoreError: `restore error: ${outcome.message}` };
}

const settleRestoreOp = enqueueActions<ArchiveContext, { type: "RESTORE"; id: number }, undefined>(({ context, event, enqueue }) => {
  const { actorId, outcome } = settledOf(event);
  enqueue.assign(settleRestore(context, actorId, outcome));
});

export const archiveMachine = setup({
  types: {
    context: {} as ArchiveContext,
    events: {} as { type: "RESTORE"; id: number },
  },
  actors: {
    fetchArchived: fromPromise<Archived[]>(() => api.fetchArchived()),
    restoreCard: fromPromise<unknown, { id: number }>(({ input }) => api.restoreCard(input.id)),
  },
}).createMachine({
  id: "archive",
  context: { items: [], ops: {}, seq: 0 },
  initial: "loading",
  states: {
    loading: {
      invoke: {
        src: "fetchArchived",
        onDone: { target: "loaded", actions: assign({ items: ({ event }) => event.output }) },
        onError: { target: "error", actions: assign({ error: ({ event }) => errorMessage(event.error) }) },
      },
    },
    loaded: {
      on: {
        RESTORE: {
          guard: ({ context, event }) => context.items.some((i) => i.id === event.id),
          actions: enqueueActions(({ context, event, enqueue }) => {
            assertEvent(event, "RESTORE");
            const index = context.items.findIndex((i) => i.id === event.id);
            const row = context.items[index];
            if (!row) return;
            const id = `restore${context.seq}`;
            enqueue.spawnChild("restoreCard", { id, input: { id: row.id } });
            enqueue.assign({
              items: context.items.filter((i) => i.id !== row.id),
              ops: { ...context.ops, [id]: { id: row.id, index, row } },
              seq: context.seq + 1,
              restoreError: undefined,
            });
          }),
        },
        "xstate.done.actor.*": { actions: settleRestoreOp },
        "xstate.error.actor.*": { actions: settleRestoreOp },
      },
    },
    error: {},
  },
});
