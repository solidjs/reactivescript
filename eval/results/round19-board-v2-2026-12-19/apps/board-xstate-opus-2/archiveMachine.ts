import { assertEvent, assign, enqueueActions, fromPromise, setup } from "xstate";
import * as api from "./api.js";
import type { Archived } from "./api.js";
import { errorMessage, writeId, writeMachine, type WriteEvent } from "./writes";

type RestoreOp = { opId: number; cardId: number };

export type ArchiveContext = {
  /** the archive as the server last gave it */
  cards: Archived[];
  error: string | null;
  /** restores sent and not answered yet */
  ops: RestoreOp[];
  nextOpId: number;
  restoreError: string | null;
};

export type ArchiveEvent = { type: "retry" } | { type: "card.restore"; cardId: number } | WriteEvent;

export const archiveMachine = setup({
  types: {
    context: {} as ArchiveContext,
    events: {} as ArchiveEvent,
  },
  actors: {
    fetchArchived: fromPromise<Archived[]>(() => api.fetchArchived()),
    write: writeMachine,
  },
}).createMachine({
  id: "archive",
  context: { cards: [], error: null, ops: [], nextOpId: 1, restoreError: null },
  initial: "loading",
  on: {
    "write.accepted": {
      actions: assign(({ context, event }) => {
        const op = context.ops.find(o => o.opId === event.opId);
        return {
          ops: context.ops.filter(o => o.opId !== event.opId),
          cards: op ? context.cards.filter(c => c.id !== op.cardId) : context.cards,
        };
      }),
    },
    "write.declined": {
      actions: assign(({ context, event }) => ({
        ops: context.ops.filter(o => o.opId !== event.opId),
        restoreError: event.message,
      })),
    },
  },
  states: {
    loading: {
      entry: assign({ error: null }),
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
        "card.restore": {
          actions: enqueueActions(({ context, event, enqueue }) => {
            assertEvent(event, "card.restore");
            const { cardId } = event;
            if (!context.cards.some(c => c.id === cardId) || context.ops.some(o => o.cardId === cardId)) return;
            const op: RestoreOp = { opId: context.nextOpId, cardId };
            enqueue.assign({ ops: [...context.ops, op], nextOpId: op.opId + 1, restoreError: null });
            enqueue.spawnChild("write", { id: writeId(op.opId), input: { opId: op.opId, request: { kind: "restore", cardId } } });
          }),
        },
      },
    },
  },
});

/** The archive as shown: restores in flight are already off the list. */
export function shownArchive(context: ArchiveContext): Archived[] {
  return context.cards.filter(c => !context.ops.some(o => o.cardId === c.id));
}
