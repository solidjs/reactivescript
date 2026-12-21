import { enqueueActions, setup } from "xstate";
import { fetchArchived, restoreCard, type Archived } from "./api.js";
import { nextRequestId, outcomeOf, request, type Outcome } from "./request";

export type Row = { id: number; title: string };
export type ListLoad = { status: "loading" } | { status: "ready" } | { status: "error"; message: string };

export type ArchiveContext = {
  load: ListLoad;
  rows: Row[];
  restoreError: string | null;
};

type Meta = { kind: "list" } | { kind: "restore"; row: Row; index: number };
type Input = { type: "restore"; id: number } | { type: "settled"; outcome: Outcome<Meta> };
type Effect = { meta: Meta; call: () => Promise<unknown> };

const listEffect: Effect = { meta: { kind: "list" }, call: () => fetchArchived() };

function update(ctx: ArchiveContext, input: Input): { patch: Partial<ArchiveContext>; effects: Effect[] } {
  if (input.type === "restore") {
    const index = ctx.rows.findIndex((r) => r.id === input.id);
    if (index < 0) return { patch: {}, effects: [] };
    const row = ctx.rows[index];
    return {
      patch: { rows: ctx.rows.filter((_, i) => i !== index), restoreError: null },
      effects: [{ meta: { kind: "restore", row, index }, call: () => restoreCard(row.id) }],
    };
  }

  const { outcome } = input;
  const { meta } = outcome;
  if (meta.kind === "list") {
    if (!outcome.ok) return { patch: { load: { status: "error", message: outcome.error } }, effects: [] };
    const rows = (outcome.value as Archived[]).map((a) => ({ id: a.id, title: a.title }));
    return { patch: { load: { status: "ready" }, rows }, effects: [] };
  }
  if (outcome.ok) return { patch: {}, effects: [] };
  const rows = [...ctx.rows];
  rows.splice(Math.min(meta.index, rows.length), 0, meta.row);
  return { patch: { rows, restoreError: `restore error: ${outcome.error}` }, effects: [] };
}

export const archiveMachine = setup({
  types: {
    context: {} as ArchiveContext,
    events: {} as { type: "restore"; id: number } | { type: string },
  },
  actors: { request },
  actions: {
    step: enqueueActions(({ context, event, enqueue }) => {
      const input: Input = event.type.startsWith("xstate.done.actor.")
        ? { type: "settled", outcome: outcomeOf<Meta>(event) }
        : (event as Input);
      const { patch, effects } = update(context, input);
      enqueue.assign(() => patch);
      for (const effect of effects) enqueue.spawnChild("request", { id: nextRequestId(), input: effect });
    }),
  },
}).createMachine({
  id: "archive",
  context: { load: { status: "loading" }, rows: [], restoreError: null },
  entry: enqueueActions(({ enqueue }) => {
    enqueue.spawnChild("request", { id: nextRequestId(), input: listEffect });
  }),
  on: {
    restore: { actions: "step" },
    "xstate.done.actor.*": { actions: "step" },
  },
});
