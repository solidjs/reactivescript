import { assign, setup } from "xstate";
import type { Archived } from "./api";
import { issue, requestMachine } from "./requests";
import type { Queue, Settled } from "./requests";

export type ArchiveLoad =
  | { state: "loading" }
  | { state: "ready"; cards: Archived[] }
  | { state: "failed"; message: string };

export interface ArchiveContext extends Queue {
  list: ArchiveLoad;
  restoreError: string | null;
}

export type ArchiveEvent = { type: "restore"; cardId: number } | Settled;

function settleArchive(ctx: ArchiveContext, event: Settled): Partial<ArchiveContext> {
  const op = ctx.ops.find((o) => o.id === event.opId);
  if (!op) return {};
  const ops = ctx.ops.filter((o) => o.id !== event.opId);
  const meta = op.meta;
  if (meta.kind === "loadArchive") {
    const list: ArchiveLoad = event.ok
      ? { state: "ready", cards: event.output as Archived[] }
      : { state: "failed", message: event.message };
    return { ops, list };
  }
  if (meta.kind === "restore") {
    if (!event.ok) return { ops, restoreError: event.message };
    if (ctx.list.state !== "ready") return { ops };
    const cards = ctx.list.cards.filter((c) => c.id !== meta.cardId);
    return { ops, list: { state: "ready", cards } };
  }
  return { ops };
}

export const archiveMachine = setup({
  types: {
    context: {} as ArchiveContext,
    events: {} as ArchiveEvent,
  },
  actors: { request: requestMachine },
}).createMachine({
  id: "archive",
  context: { nextId: 1, ops: [], list: { state: "loading" }, restoreError: null },
  entry: assign(({ context, spawn }) =>
    issue(context, (input) => { spawn("request", { input }); }, { kind: "loadArchive" }),
  ),
  on: {
    restore: {
      actions: assign(({ context, event, spawn }) => {
        if (context.list.state !== "ready") return {};
        const next = { ...context, restoreError: null };
        return issue(next, (input) => { spawn("request", { input }); }, { kind: "restore", cardId: event.cardId });
      }),
    },
    settled: {
      actions: assign(({ context, event }) => settleArchive(context, event)),
    },
  },
});
