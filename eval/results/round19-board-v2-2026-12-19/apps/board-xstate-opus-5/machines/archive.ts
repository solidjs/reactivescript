import { assign, enqueueActions, fromCallback, fromPromise, setup, type ActorRefFrom, type EventObject } from "xstate";
import { fetchArchived, restoreCard, type Archived } from "../api.js";
import { PENDING, messageOf, nextTicket } from "../model";

type Restore = { opId: number; id: number; accepted: number };
type WriteEvent = { type: "restore.ok"; opId: number } | { type: "restore.fail"; opId: number; message: string };

const restorer = fromCallback<EventObject, Restore>(({ input, sendBack }) => {
  let live = true;
  restoreCard(input.id).then(
    () => { if (live) sendBack({ type: "restore.ok", opId: input.opId } satisfies WriteEvent); },
    error => { if (live) sendBack({ type: "restore.fail", opId: input.opId, message: messageOf(error) } satisfies WriteEvent); },
  );
  return () => { live = false; };
});

export type ArchiveContext = {
  data: Archived[];
  ticket: number;
  requested: number;
  error: string | null;
  restores: Restore[];
  nextOpId: number;
  restoreError: string | null;
};

/** The archived cards as shown: restores in flight, or accepted but not yet seen by a fetch, are taken off. */
export const archivedRows = (c: ArchiveContext) =>
  c.data.filter(a => !c.restores.some(r => r.id === a.id && c.ticket < r.accepted));

export const archiveMachine = setup({
  types: {
    context: {} as ArchiveContext,
    events: {} as { type: "retry" } | { type: "restore"; id: number } | WriteEvent,
  },
  actors: {
    fetchArchived: fromPromise<Archived[]>(() => fetchArchived()),
    restorer,
  },
  actions: {
    request: assign({ requested: () => nextTicket() }),
  },
}).createMachine({
  id: "archive",
  context: { data: [], ticket: 0, requested: 0, error: null, restores: [], nextOpId: 1, restoreError: null },
  initial: "loading",
  states: {
    loading: {
      entry: "request",
      invoke: {
        src: "fetchArchived",
        onDone: {
          target: "ready",
          actions: assign({ data: ({ event }) => event.output, ticket: ({ context }) => context.requested, error: null }),
        },
        onError: { target: "failed", actions: assign({ error: ({ event }) => messageOf(event.error) }) },
      },
    },
    failed: {
      on: { retry: "loading" },
    },
    ready: {
      initial: "idle",
      states: {
        idle: {},
        refreshing: {
          entry: "request",
          invoke: {
            src: "fetchArchived",
            onDone: {
              target: "idle",
              actions: assign({ data: ({ event }) => event.output, ticket: ({ context }) => context.requested }),
            },
            onError: { target: "idle" },
          },
        },
      },
      on: {
        restore: {
          actions: enqueueActions(({ context, event, enqueue }) => {
            if (!archivedRows(context).some(a => a.id === event.id)) return;
            const op: Restore = { opId: context.nextOpId, id: event.id, accepted: PENDING };
            enqueue.assign({ restores: [...context.restores, op], nextOpId: context.nextOpId + 1, restoreError: null });
            enqueue.spawnChild("restorer", { id: `restore-${op.opId}`, input: op });
          }),
        },
        "restore.ok": {
          target: ".refreshing",
          reenter: true,
          actions: enqueueActions(({ context, event, enqueue }) => {
            enqueue.stopChild(`restore-${event.opId}`);
            const accepted = nextTicket();
            enqueue.assign({ restores: context.restores.map(r => (r.opId === event.opId ? { ...r, accepted } : r)) });
          }),
        },
        "restore.fail": {
          target: ".refreshing",
          reenter: true,
          actions: enqueueActions(({ context, event, enqueue }) => {
            enqueue.stopChild(`restore-${event.opId}`);
            enqueue.assign({ restores: context.restores.filter(r => r.opId !== event.opId), restoreError: event.message });
          }),
        },
      },
    },
  },
});

export type ArchiveRef = ActorRefFrom<typeof archiveMachine>;
