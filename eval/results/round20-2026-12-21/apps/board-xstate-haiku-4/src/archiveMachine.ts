import { enqueueActions, setup } from "xstate";
import { fetchArchived, restoreCard } from "./api.js";
import type { Archived } from "./api.js";
import { request, type RequestInput, type Settled } from "./request";

export type ArchiveCtx = {
  clock: number;
  list: Archived[] | null;
  listError: string | null;
  /** ids the user has restored, or is restoring: their rows are off the page */
  restored: number[];
  restoreError: string | null;
};

export type ArchiveEv = { type: "restore"; id: number } | Settled;

const initialCtx: ArchiveCtx = { clock: 0, list: null, listError: null, restored: [], restoreError: null };

type Plan = { ctx: ArchiveCtx; reqs: RequestInput[] };

function step(ctx: ArchiveCtx, ev: ArchiveEv): Plan {
  const keep: Plan = { ctx, reqs: [] };
  if (ev.type === "restore") {
    if (ctx.restored.includes(ev.id)) return keep;
    const n = ctx.clock + 1;
    const id = ev.id;
    return {
      ctx: { ...ctx, clock: n, restored: [...ctx.restored, id], restoreError: null },
      reqs: [{ reqId: `restore-${n}`, tag: { kind: "restore", key: id }, run: () => restoreCard(id) }],
    };
  }
  const tag = ev.tag;
  if (tag.kind === "archived") {
    if (ev.ok) return { ctx: { ...ctx, list: ev.value as Archived[], listError: null }, reqs: [] };
    return { ctx: { ...ctx, listError: ev.message }, reqs: [] };
  }
  if (tag.kind === "restore") {
    if (ev.ok) return keep;
    return {
      ctx: {
        ...ctx,
        restored: ctx.restored.filter((id) => id !== tag.key),
        restoreError: `restore error: ${ev.message}`,
      },
      reqs: [],
    };
  }
  return keep;
}

export const archiveMachine = setup({
  types: { context: {} as ArchiveCtx, events: {} as ArchiveEv },
  actors: { request },
  actions: {
    start: enqueueActions(({ context, enqueue }) => {
      const n = context.clock + 1;
      enqueue.assign({ ...context, clock: n });
      enqueue.spawnChild("request", {
        id: `archived-${n}`,
        input: { reqId: `archived-${n}`, tag: { kind: "archived", startedAt: n }, run: () => fetchArchived() },
      });
    }),
    run: enqueueActions(({ context, event, enqueue }) => {
      const plan = step(context, event);
      enqueue.assign(plan.ctx);
      for (const r of plan.reqs) enqueue.spawnChild("request", { id: r.reqId, input: r });
      if (event.type === "settled") enqueue.stopChild(event.reqId);
    }),
  },
}).createMachine({
  id: "archive",
  context: initialCtx,
  entry: "start",
  on: {
    restore: { actions: "run" },
    settled: { actions: "run" },
  },
});
