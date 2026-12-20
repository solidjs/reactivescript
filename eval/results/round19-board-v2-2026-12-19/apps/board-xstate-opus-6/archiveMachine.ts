import { assign, enqueueActions, fromPromise, setup, stopChild } from "xstate";
import * as api from "./api";
import type { Archived } from "./api";
import { errorMessage, writeRequest, type WriteFail, type WriteOk } from "./request";

type Restore = { opId: number; id: number; confirmed: boolean };

export type ArchiveContext = {
  /** the archive as the server last confirmed it */
  base: Archived[];
  /** restores not yet folded into base, oldest first */
  ops: Restore[];
  nextOpId: number;
  loadError: string;
  restoreError: string | null;
};

export type ArchiveEvent = { type: "retry" } | { type: "restore"; id: number } | WriteOk | WriteFail;

export const visibleArchive = (ctx: Pick<ArchiveContext, "base" | "ops">): Archived[] => {
  const gone = new Set(ctx.ops.map(o => o.id));
  return ctx.base.filter(a => !gone.has(a.id));
};

function settle(base: Archived[], ops: Restore[]): Pick<ArchiveContext, "base" | "ops"> {
  let i = 0;
  let next = base;
  while (i < ops.length && ops[i].confirmed) {
    const id = ops[i++].id;
    next = next.filter(a => a.id !== id);
  }
  return { base: next, ops: ops.slice(i) };
}

export const archiveMachine = setup({
  types: {
    context: {} as ArchiveContext,
    events: {} as ArchiveEvent,
  },
  actors: {
    fetchArchived: fromPromise<Archived[]>(() => api.fetchArchived()),
    writeRequest,
  },
}).createMachine({
  id: "archive",
  initial: "loading",
  context: { base: [], ops: [], nextOpId: 1, loadError: "", restoreError: null },
  states: {
    loading: {
      invoke: {
        src: "fetchArchived",
        onDone: { target: "ready", actions: assign({ base: ({ event }) => event.output }) },
        onError: { target: "failed", actions: assign({ loadError: ({ event }) => errorMessage(event.error) }) },
      },
    },
    failed: { on: { retry: "loading" } },
    ready: {
      on: {
        restore: {
          actions: enqueueActions(({ context, event, enqueue }) => {
            if (!visibleArchive(context).some(a => a.id === event.id)) return;
            const opId = context.nextOpId;
            const id = event.id;
            enqueue.assign({ ops: [...context.ops, { opId, id, confirmed: false }], nextOpId: opId + 1, restoreError: null });
            enqueue.spawnChild("writeRequest", { id: `op-${opId}`, input: { opId, run: () => api.restoreCard(id) } });
          }),
        },
      },
    },
  },
  on: {
    "write.ok": {
      actions: [
        assign(({ context, event }) => settle(context.base, context.ops.map(o => (o.opId === event.opId ? { ...o, confirmed: true } : o)))),
        stopChild(({ event }) => `op-${event.opId}`),
      ],
    },
    "write.fail": {
      actions: [
        assign(({ context, event }) => {
          if (!context.ops.some(o => o.opId === event.opId)) return {};
          return {
            ...settle(context.base, context.ops.filter(o => o.opId !== event.opId)),
            restoreError: `restore error: ${event.message}`,
          };
        }),
        stopChild(({ event }) => `op-${event.opId}`),
      ],
    },
  },
});
