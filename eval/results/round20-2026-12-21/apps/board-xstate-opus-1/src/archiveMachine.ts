import { assign, enqueueActions, fromPromise, setup } from "xstate";
import * as api from "./api.js";
import type { Archived } from "./api.js";
import { messageOf, type Op } from "./model";
import { writeMachine, type WriteEvent } from "./writeMachine";

type RestoreOp = Extract<Op, { kind: "restore" }>;

export type ArchiveContext = {
  /** what the server last said */
  base: Archived[];
  /** restores the server has not answered yet */
  ops: RestoreOp[];
  seq: number;
  loadError: string;
  restoreError: string;
};

export type ArchiveEvent = { type: "retry" } | { type: "restore"; id: number } | WriteEvent;

export function archivedView(context: ArchiveContext): Archived[] {
  return context.base.filter(card => !context.ops.some(op => op.cardId === card.id));
}

export const fetchArchived = fromPromise<Archived[]>(() => api.fetchArchived());

export const archiveMachine = setup({
  types: {
    context: {} as ArchiveContext,
    events: {} as ArchiveEvent,
  },
  actors: { fetchArchived, writeMachine },
  actions: {
    beginRestore: enqueueActions(({ context, event, enqueue }) => {
      if (event.type !== "restore") return;
      if (!archivedView(context).some(c => c.id === event.id)) return;
      const op: RestoreOp = { kind: "restore", seq: context.seq, cardId: event.id };
      enqueue.assign({ ops: [...context.ops, op], seq: op.seq + 1, restoreError: "" });
      enqueue.spawnChild("writeMachine", { id: `write-${op.seq}`, input: op });
    }),
    restoreAccepted: assign(({ context, event }) => {
      if (event.type !== "write.accepted") return {};
      const op = context.ops.find(o => o.seq === event.seq);
      if (!op) return {};
      return { ops: context.ops.filter(o => o !== op), base: context.base.filter(c => c.id !== op.cardId) };
    }),
    restoreDeclined: assign(({ context, event }) => {
      if (event.type !== "write.declined") return {};
      const op = context.ops.find(o => o.seq === event.seq);
      if (!op) return {};
      return { ops: context.ops.filter(o => o !== op), restoreError: `restore error: ${event.message}` };
    }),
  },
}).createMachine({
  id: "archive",
  context: { base: [], ops: [], seq: 0, loadError: "", restoreError: "" },
  initial: "loading",
  on: {
    "write.accepted": { actions: "restoreAccepted" },
    "write.declined": { actions: "restoreDeclined" },
  },
  states: {
    loading: {
      entry: assign({ loadError: "" }),
      invoke: {
        src: "fetchArchived",
        onDone: { target: "ready", actions: assign({ base: ({ event }) => event.output }) },
        onError: { target: "failed", actions: assign({ loadError: ({ event }) => `archive error: ${messageOf(event.error)}` }) },
      },
    },
    failed: { on: { retry: "loading" } },
    ready: { on: { restore: { actions: "beginRestore" } } },
  },
});
