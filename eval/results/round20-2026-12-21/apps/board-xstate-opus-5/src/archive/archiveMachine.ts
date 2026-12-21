import { assertEvent, assign, enqueueActions, fromPromise, setup } from "xstate";
import * as api from "../api";
import type { Archived } from "../api";
import { errorMessage } from "../board/model";
import { createWriter, type WriteDoneEvent, type WriteFailedEvent } from "../writer";

type RestoreOp = { opId: number; id: number };

export type ArchiveContext = {
  /** the archive as the server last gave it */
  cards: Archived[];
  /** restores in the air */
  ops: RestoreOp[];
  nextOpId: number;
  loadError: string | null;
  restoreError: string | null;
  /** writes started or settled; an answer asked at an older seq may be out of date */
  seq: number;
  fetchSeq: number;
  dirty: boolean;
};

export type ArchiveEvent =
  | { type: "retry" }
  | { type: "restore"; id: number }
  | WriteDoneEvent<RestoreOp, unknown>
  | WriteFailedEvent<RestoreOp>;

/** the archive as shown: rows being restored are off it */
export const viewArchive = (context: ArchiveContext) => context.cards.filter(c => !context.ops.some(o => o.id === c.id));

export const archiveMachine = setup({
  types: {
    context: {} as ArchiveContext,
    events: {} as ArchiveEvent,
  },
  actors: {
    fetchArchived: fromPromise<Archived[]>(() => api.fetchArchived()),
    writer: createWriter<RestoreOp, unknown>(op => api.restoreCard(op.id)),
  },
}).createMachine({
  id: "archive",
  context: { cards: [], ops: [], nextOpId: 1, loadError: null, restoreError: null, seq: 0, fetchSeq: 0, dirty: false },
  initial: "loading",
  on: {
    "write.done": {
      actions: assign(({ context, event }) => {
        assertEvent(event, "write.done");
        return {
          cards: context.cards.filter(c => c.id !== event.op.id),
          ops: context.ops.filter(o => o.opId !== event.op.opId),
          seq: context.seq + 1,
          dirty: true,
        };
      }),
    },
    "write.failed": {
      actions: assign(({ context, event }) => {
        assertEvent(event, "write.failed");
        return {
          ops: context.ops.filter(o => o.opId !== event.op.opId),
          restoreError: event.message,
          seq: context.seq + 1,
          dirty: true,
        };
      }),
    },
  },
  states: {
    loading: {
      entry: assign(({ context }) => ({ loadError: null, dirty: false, fetchSeq: context.seq })),
      invoke: {
        src: "fetchArchived",
        onDone: {
          target: "ready",
          actions: assign(({ context, event }) => ({ cards: event.output, dirty: context.seq !== context.fetchSeq })),
        },
        onError: {
          target: "failed",
          actions: assign(({ event }) => ({ loadError: errorMessage(event.error) })),
        },
      },
    },
    failed: {
      on: { retry: { target: "loading" } },
    },
    ready: {
      initial: "idle",
      on: {
        restore: {
          actions: enqueueActions(({ context, event, enqueue }) => {
            if (!viewArchive(context).some(c => c.id === event.id)) return;
            const op: RestoreOp = { opId: context.nextOpId, id: event.id };
            enqueue.assign({
              ops: [...context.ops, op],
              nextOpId: context.nextOpId + 1,
              seq: context.seq + 1,
              restoreError: null,
            });
            enqueue.spawnChild("writer", { id: `restore-${op.opId}`, input: { op } });
          }),
        },
      },
      states: {
        idle: {
          always: { guard: ({ context }) => context.dirty && context.ops.length === 0, target: "refreshing" },
        },
        refreshing: {
          entry: assign(({ context }) => ({ dirty: false, fetchSeq: context.seq })),
          invoke: {
            src: "fetchArchived",
            onDone: [
              {
                guard: ({ context }) => context.seq === context.fetchSeq,
                target: "idle",
                actions: assign(({ event }) => ({ cards: event.output })),
              },
              { target: "idle", actions: assign({ dirty: true }) },
            ],
            onError: { target: "idle" },
          },
        },
      },
    },
  },
});
