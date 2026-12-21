import { assign, fromPromise, setup } from "xstate";
import { fetchArchived } from "./api";
import type { Archived } from "./api";
import { opMachine } from "./opMachine";
import { errorMessage, type Op } from "./model";

export type ArchiveEvent =
  | { type: "restore"; id: number }
  | { type: "op.accepted"; key: number; op: Op; output: unknown }
  | { type: "op.declined"; key: number; op: Op; message: string };

/** a restore in the air: its row is off the list until the server answers */
type PendingRestore = { key: number; row: Archived; index: number };

export type ArchiveContext = {
  rows: Archived[];
  pending: PendingRestore[];
  nextKey: number;
  loadError?: string;
  restoreError?: string;
};

/** the archive page: the archived cards, and restores in the air */
export const archiveMachine = setup({
  types: {
    context: {} as ArchiveContext,
    events: {} as ArchiveEvent,
  },
  actors: {
    fetchArchived: fromPromise<Archived[]>(() => fetchArchived()),
    op: opMachine,
  },
}).createMachine({
  id: "archive",
  context: { rows: [], pending: [], nextKey: 1 },
  initial: "loading",
  states: {
    loading: {
      invoke: {
        src: "fetchArchived",
        onDone: { target: "ready", actions: assign(({ event }) => ({ rows: event.output })) },
        onError: {
          target: "failed",
          actions: assign(({ event }) => ({ loadError: errorMessage(event.error) })),
        },
      },
    },
    ready: {},
    failed: {},
  },
  on: {
    restore: {
      actions: assign(({ context, event, spawn }) => {
        const index = context.rows.findIndex((r) => r.id === event.id);
        if (index < 0) return {};
        const row = context.rows[index];
        const key = context.nextKey;
        const op = { kind: "restore", id: event.id, key } as Op;
        spawn("op", { id: `op-${key}`, input: { op } });
        return {
          rows: context.rows.filter((r) => r.id !== event.id),
          pending: [...context.pending, { key, row, index }],
          nextKey: key + 1,
          restoreError: undefined,
        };
      }),
    },
    "op.accepted": {
      actions: assign(({ context, event }) => ({
        pending: context.pending.filter((p) => p.key !== event.key),
      })),
    },
    "op.declined": {
      actions: assign(({ context, event }) => {
        const p = context.pending.find((x) => x.key === event.key);
        const rows = [...context.rows];
        if (p) rows.splice(Math.min(p.index, rows.length), 0, p.row);
        return {
          rows,
          pending: context.pending.filter((x) => x.key !== event.key),
          restoreError: event.message,
        };
      }),
    },
  },
});
