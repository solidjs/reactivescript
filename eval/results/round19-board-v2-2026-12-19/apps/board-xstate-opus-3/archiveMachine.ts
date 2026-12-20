import { assign, enqueueActions, setup } from "xstate";
import type { Archived } from "./api.js";
import { errorMessage, fetchArchived, opMachine, type Op, type OpEvent } from "./requests";

export type ArchiveContext = {
  /** archived cards as the server last told us, with the restores it accepted since */
  rows: Archived[];
  /** restores in the air; their rows are off the list */
  pending: Op[];
  nextOpId: number;
  loadError: string | null;
  restoreError: string | null;
};

export type ArchiveEvent = { type: "restore"; cardId: number } | { type: "retry" } | { type: "refresh" } | OpEvent;

const output = <T,>(event: unknown) => (event as { output: T }).output;

export const showArchive = (context: ArchiveContext): Archived[] =>
  context.rows.filter(r => !context.pending.some(p => p.kind === "restore" && p.cardId === r.id));

export const archiveMachine = setup({
  types: { context: {} as ArchiveContext, events: {} as ArchiveEvent },
  actors: { fetchArchived, opMachine },
  guards: {
    isShown: ({ context, event }) => event.type === "restore" && showArchive(context).some(r => r.id === event.cardId),
  },
  actions: {
    storeRows: assign(({ event }) => ({ rows: output<Archived[]>(event) })),
    refreshRows: assign(({ context, event }) => (context.pending.length ? {} : { rows: output<Archived[]>(event) })),
    storeLoadError: assign(({ event }) => ({ loadError: errorMessage((event as unknown as { error: unknown }).error) })),
    clearLoadError: assign({ loadError: null }),
    startRestore: enqueueActions(({ context, event, enqueue }) => {
      if (event.type !== "restore") return;
      const op: Op = { kind: "restore", opId: context.nextOpId, cardId: event.cardId };
      enqueue.assign({ pending: [...context.pending, op], nextOpId: context.nextOpId + 1, restoreError: null });
      enqueue.spawnChild("opMachine", { input: op });
    }),
    settle: enqueueActions(({ context, event, enqueue }) => {
      if (event.type !== "op.accepted" && event.type !== "op.declined") return;
      const pending = context.pending.filter(p => p.opId !== event.op.opId);
      if (event.type === "op.accepted") {
        enqueue.assign({ pending, rows: context.rows.filter(r => r.id !== (event.op.kind === "restore" ? event.op.cardId : event.result.value.id)) });
      } else {
        enqueue.assign({ pending, restoreError: event.message });
      }
      if (!pending.length) enqueue.raise({ type: "refresh" });
    }),
  },
}).createMachine({
  id: "archive",
  context: { rows: [], pending: [], nextOpId: 1, loadError: null, restoreError: null },
  on: {
    "op.accepted": { actions: "settle" },
    "op.declined": { actions: "settle" },
  },
  initial: "loading",
  states: {
    loading: {
      entry: "clearLoadError",
      invoke: {
        src: "fetchArchived",
        onDone: { target: "ready", actions: "storeRows" },
        onError: { target: "error", actions: "storeLoadError" },
      },
    },
    error: {
      on: { retry: { target: "loading" } },
    },
    ready: {
      initial: "idle",
      on: {
        restore: { guard: "isShown", actions: "startRestore" },
        refresh: { target: ".refreshing", reenter: true },
      },
      states: {
        idle: {},
        refreshing: {
          invoke: {
            src: "fetchArchived",
            onDone: { target: "idle", actions: "refreshRows" },
            onError: { target: "idle" },
          },
        },
      },
    },
  },
});
