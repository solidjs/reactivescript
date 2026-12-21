import { assign, enqueueActions, fromPromise, setup } from "xstate";
import * as api from "./api.js";
import type { Archived } from "./api.js";
import { createRequestMachine, messageOf } from "./request";

type Restore = { opId: number; id: number };

type Req = { kind: "list"; seq: number; epoch: number } | { kind: "restore"; op: Restore };

type ServerEvent =
  | { type: "list.loaded"; seq: number; epoch: number; list: Archived[] }
  | { type: "list.failed"; seq: number; epoch: number; message: string }
  | { type: "restore.accepted"; op: Restore }
  | { type: "restore.declined"; op: Restore; message: string };

export type ArchiveEvent = { type: "retry" } | { type: "restore"; id: number } | ServerEvent;

async function perform(req: Req): Promise<ServerEvent> {
  if (req.kind === "list") {
    try {
      return { type: "list.loaded", seq: req.seq, epoch: req.epoch, list: await api.fetchArchived() };
    } catch (e) {
      return { type: "list.failed", seq: req.seq, epoch: req.epoch, message: messageOf(e) };
    }
  }
  try {
    await api.restoreCard(req.op.id);
    return { type: "restore.accepted", op: req.op };
  } catch (e) {
    return { type: "restore.declined", op: req.op, message: messageOf(e) };
  }
}

export type ArchiveContext = {
  /** the server's last word on the archive */
  list: Archived[];
  error: string;
  /** restores sent and not yet answered; the page shows the list without them */
  ops: Restore[];
  counter: number;
  /** the latest refresh asked; older answers are dropped */
  seq: number;
  /** bumped when a restore is accepted: a refresh asked before it may predate it */
  epoch: number;
  /** wants asking again once no restore is out */
  dirty: boolean;
  restoreError: string | null;
};

export function archiveView(ctx: ArchiveContext): Archived[] {
  const pending = new Set(ctx.ops.map(o => o.id));
  return ctx.list.filter(a => !pending.has(a.id));
}

export const archiveMachine = setup({
  types: {
    context: {} as ArchiveContext,
    events: {} as ArchiveEvent,
  },
  actors: {
    fetchArchived: fromPromise(() => api.fetchArchived()),
    request: createRequestMachine<Req>(perform),
  },
  actions: {
    restore: enqueueActions(({ context, event, enqueue }) => {
      if (event.type !== "restore") return;
      if (!archiveView(context).some(a => a.id === event.id)) return;
      const op = { opId: context.counter + 1, id: event.id };
      enqueue.assign({ counter: op.opId, ops: [...context.ops, op], restoreError: null });
      enqueue.spawnChild("request", { input: { kind: "restore", op } });
    }),
    settle: enqueueActions(({ context, event, enqueue }) => {
      if (event.type !== "restore.accepted" && event.type !== "restore.declined") return;
      const { op } = event;
      const ops = context.ops.filter(o => o.opId !== op.opId);
      let { list, epoch, restoreError, counter, seq } = context;
      if (event.type === "restore.accepted") {
        list = list.filter(a => a.id !== op.id);
        epoch += 1;
      } else {
        restoreError = event.message;
      }
      let dirty = true;
      if (ops.length === 0) {
        // Catch up with the server (and other people) once none of our restores is out.
        dirty = false;
        seq = counter = counter + 1;
        enqueue.spawnChild("request", { input: { kind: "list", seq, epoch } });
      }
      enqueue.assign({ ops, list, epoch, restoreError, counter, seq, dirty });
    }),
    refreshed: enqueueActions(({ context, event, enqueue }) => {
      if (event.type !== "list.loaded" && event.type !== "list.failed") return;
      if (event.seq !== context.seq) return;
      if (event.epoch !== context.epoch) {
        if (context.ops.length > 0) {
          enqueue.assign({ dirty: true });
        } else {
          const seq = context.counter + 1;
          enqueue.assign({ counter: seq, seq, dirty: false });
          enqueue.spawnChild("request", { input: { kind: "list", seq, epoch: context.epoch } });
        }
        return;
      }
      // A refresh that fails leaves the list as it is.
      if (event.type === "list.loaded") enqueue.assign({ list: event.list });
    }),
  },
}).createMachine({
  id: "archive",
  context: { list: [], error: "", ops: [], counter: 0, seq: 0, epoch: 0, dirty: false, restoreError: null },
  initial: "loading",
  states: {
    loading: {
      invoke: {
        src: "fetchArchived",
        onDone: { target: "ready", actions: assign({ list: ({ event }) => event.output, error: "" }) },
        onError: { target: "failed", actions: assign({ error: ({ event }) => messageOf(event.error) }) },
      },
    },
    failed: {
      on: { retry: "loading" },
    },
    ready: {
      on: {
        restore: { actions: "restore" },
        "restore.accepted": { actions: "settle" },
        "restore.declined": { actions: "settle" },
        "list.loaded": { actions: "refreshed" },
        "list.failed": { actions: "refreshed" },
      },
    },
  },
});
