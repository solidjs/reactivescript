import { assign, setup } from "xstate";
import type { Archived } from "./api";
import { requestMachine, type Result } from "./requests";

export type ArchiveRow = { id: number; title: string };

type ArchivePending = { kind: "load" } | { kind: "restore"; row: ArchiveRow; index: number };

export type ArchiveContext = {
  nextOp: number;
  ops: Record<number, ArchivePending>;
  loadOp: number;
  status: "loading" | "ready" | "error";
  rows: ArchiveRow[];
  error: string;
  restoreError: string;
};

export type ArchiveEvent = { type: "restore"; id: number } | { type: "settled"; opId: number; result: Result };

function settleArchive(context: ArchiveContext, event: { opId: number; result: Result }): Partial<ArchiveContext> {
  const op = context.ops[event.opId];
  if (!op) return {};
  const ops = { ...context.ops };
  delete ops[event.opId];
  const { result } = event;

  if (op.kind === "load") {
    if (context.loadOp !== event.opId) return { ops };
    if (!result.ok) return { ops, status: "error", error: result.message };
    const rows = (result.value as Archived[]).map((card) => ({ id: card.id, title: card.title }));
    return { ops, status: "ready", rows };
  }

  if (result.ok) return { ops };
  // the server declined the restore: the row goes back where it was
  const rows = [...context.rows];
  rows.splice(Math.min(op.index, rows.length), 0, op.row);
  return { ops, rows, restoreError: `restore error: ${result.message}` };
}

/** the archive page: loads the archived cards when it opens, restores them one at a time or together */
export const archiveMachine = setup({
  types: {
    context: {} as ArchiveContext,
    events: {} as ArchiveEvent,
  },
  actors: { request: requestMachine },
}).createMachine({
  id: "archive",
  context: { nextOp: 1, ops: {}, loadOp: 0, status: "loading", rows: [], error: "", restoreError: "" },
  entry: assign(({ context, spawn }) => {
    const opId = context.nextOp;
    spawn("request", { id: `op-${opId}`, input: { opId, call: { op: "fetchArchived" } } });
    return { nextOp: opId + 1, ops: { [opId]: { kind: "load" } }, loadOp: opId, status: "loading" };
  }),
  on: {
    restore: {
      actions: assign(({ context, event, spawn }) => {
        const index = context.rows.findIndex((row) => row.id === event.id);
        if (index < 0) return {};
        const row = context.rows[index];
        const opId = context.nextOp;
        spawn("request", { id: `op-${opId}`, input: { opId, call: { op: "restoreCard", id: row.id } } });
        return {
          nextOp: opId + 1,
          ops: { ...context.ops, [opId]: { kind: "restore", row, index } },
          rows: context.rows.filter((candidate) => candidate.id !== row.id),
          restoreError: "",
        };
      }),
    },
    settled: {
      actions: assign(({ context, event }) => settleArchive(context, event)),
    },
  },
});
