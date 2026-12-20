import { assign, fromPromise, setup } from "xstate";
import * as api from "./api.js";
import type { Archived } from "./api.js";
import { messageOf, writeOp, type Pending, type Write, type WriteSettled } from "./writes.js";

export type ArchiveContext = {
  rows: Archived[];
  loadError: string | null;
  ops: Pending[];
  restoreError: string | null;
};

export type ArchiveEvent = { type: "RESTORE"; id: number; opId: string } | WriteSettled;

const fetchArchivedLogic = fromPromise<Archived[]>(() => api.fetchArchived());

/** The archive page: its rows, with restores in the air taken off the list. */
export const archiveMachine = setup({
  types: {
    context: {} as ArchiveContext,
    events: {} as ArchiveEvent,
  },
  actors: { fetchArchived: fetchArchivedLogic, writeOp },
}).createMachine({
  id: "archive",
  context: { rows: [], loadError: null, ops: [], restoreError: null },
  initial: "loading",
  states: {
    loading: {
      invoke: {
        src: "fetchArchived",
        onDone: { target: "ready", actions: assign({ rows: ({ event }) => event.output }) },
        onError: { target: "error", actions: assign({ loadError: ({ event }) => messageOf(event.error) }) },
      },
    },
    ready: {
      on: {
        RESTORE: {
          actions: assign(({ context, event, spawn }) => {
            const write: Write = { kind: "restore", id: event.id };
            spawn("writeOp", { id: event.opId, input: { opId: event.opId, write } });
            return { restoreError: null, ops: [...context.ops, { opId: event.opId, write }] };
          }),
        },
      },
    },
    error: {},
  },
  on: {
    WRITE_SETTLED: {
      actions: assign(({ context, event }) => {
        const op = context.ops.find(o => o.opId === event.opId);
        if (!op) return {};
        const ops = context.ops.filter(o => o !== op);
        if (!event.ok) return { ops, restoreError: event.message };
        return { ops, rows: context.rows.filter(r => op.write.kind !== "restore" || r.id !== op.write.id) };
      }),
    },
  },
});
