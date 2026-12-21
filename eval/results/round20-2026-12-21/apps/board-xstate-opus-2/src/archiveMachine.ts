import { assign, enqueueActions, fromCallback, fromPromise, setup, stopChild, type EventObject } from "xstate";
import * as api from "./api";
import type { Archived } from "./api";
import { errorMessage } from "./boardModel";

type Restore = { opId: number; id: number };
type RestoreDone = { type: "restore.done"; opId: number };
type RestoreFailed = { type: "restore.failed"; opId: number; message: string };

export type ArchiveEvent = { type: "restore"; id: number } | { type: "retry" } | RestoreDone | RestoreFailed;

export type ArchiveContext = {
  cards: Archived[];
  error: string;
  ops: Restore[];
  seq: number;
  restoreError: string | null;
};

const fetchArchivedLogic = fromPromise<Archived[]>(() => api.fetchArchived());

const restoreLogic = fromCallback<EventObject, Restore, RestoreDone | RestoreFailed>(({ input, sendBack }) => {
  let live = true;
  api.restoreCard(input.id).then(
    () => {
      if (live) sendBack({ type: "restore.done", opId: input.opId });
    },
    error => {
      if (live) sendBack({ type: "restore.failed", opId: input.opId, message: errorMessage(error) });
    },
  );
  return () => {
    live = false;
  };
});

export const archiveMachine = setup({
  types: {
    context: {} as ArchiveContext,
    events: {} as ArchiveEvent,
  },
  actors: { fetchArchived: fetchArchivedLogic, restore: restoreLogic },
}).createMachine({
  id: "archive",
  initial: "loading",
  context: { cards: [], error: "", ops: [], seq: 0, restoreError: null },
  states: {
    loading: {
      invoke: {
        src: "fetchArchived",
        onDone: { target: "ready", actions: assign({ cards: ({ event }) => event.output }) },
        onError: { target: "failed", actions: assign({ error: ({ event }) => errorMessage(event.error) }) },
      },
    },
    failed: {
      on: { retry: "loading" },
    },
    ready: {
      on: {
        restore: {
          guard: ({ context, event }) =>
            context.cards.some(c => c.id === event.id) && !context.ops.some(o => o.id === event.id),
          actions: enqueueActions(({ context, event, enqueue }) => {
            const op: Restore = { opId: context.seq, id: event.id };
            enqueue.assign({ ops: [...context.ops, op], seq: context.seq + 1, restoreError: null });
            enqueue.spawnChild("restore", { id: `restore-${op.opId}`, input: op });
          }),
        },
        "restore.done": {
          actions: [
            assign(({ context, event }) => {
              const op = context.ops.find(o => o.opId === event.opId);
              if (!op) return {};
              return { cards: context.cards.filter(c => c.id !== op.id), ops: context.ops.filter(o => o !== op) };
            }),
            stopChild(({ event }) => `restore-${event.opId}`),
          ],
        },
        "restore.failed": {
          actions: [
            assign(({ context, event }) => ({
              ops: context.ops.filter(o => o.opId !== event.opId),
              restoreError: event.message,
            })),
            stopChild(({ event }) => `restore-${event.opId}`),
          ],
        },
      },
    },
  },
});

export function archiveView(context: ArchiveContext): Archived[] {
  const out = new Set(context.ops.map(o => o.id));
  return context.cards.filter(c => !out.has(c.id));
}
