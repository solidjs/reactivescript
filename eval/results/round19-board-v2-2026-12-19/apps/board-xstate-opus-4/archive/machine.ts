import { assign, fromPromise, setup, spawnChild, type DoneActorEvent, type ErrorActorEvent } from "xstate";
import * as api from "../api";
import type { Archived } from "../api";
import { messageOf } from "../board/machine";

type Restore = { opId: number; id: number };

export type ArchiveContext = {
  list: Archived[];
  /** restores the server has not answered yet; their rows are hidden */
  restoring: Restore[];
  nextOpId: number;
  loadError: string | null;
  restoreError: string | null;
};

type ArchiveEvent =
  | { type: "retry" }
  | { type: "restore"; id: number }
  | DoneActorEvent<unknown, string>
  | ErrorActorEvent<unknown, string>;

const PREFIX = "restore-";
const opIdOf = (actorId: string) => (actorId.startsWith(PREFIX) ? Number(actorId.slice(PREFIX.length)) : null);

const restoreCard = fromPromise<{ id: number }, number>(({ input }) => api.restoreCard(input));

export const archiveMachine = setup({
  types: { context: {} as ArchiveContext, events: {} as ArchiveEvent },
  actors: {
    fetchArchived: fromPromise<Archived[]>(() => api.fetchArchived()),
    restoreCard,
  },
  guards: {
    isRestore: ({ event }) => "actorId" in event && opIdOf(event.actorId) !== null,
  },
}).createMachine({
  id: "archive",
  context: { list: [], restoring: [], nextOpId: 1, loadError: null, restoreError: null },
  initial: "loading",
  on: {
    "xstate.done.actor.*": {
      guard: "isRestore",
      actions: assign(({ context, event }) => {
        const opId = opIdOf((event as DoneActorEvent<unknown, string>).actorId);
        const op = context.restoring.find(r => r.opId === opId);
        if (!op) return {};
        return { list: context.list.filter(c => c.id !== op.id), restoring: context.restoring.filter(r => r !== op) };
      }),
    },
    "xstate.error.actor.*": {
      guard: "isRestore",
      actions: assign(({ context, event }) => {
        const e = event as ErrorActorEvent<unknown, string>;
        const opId = opIdOf(e.actorId);
        return { restoring: context.restoring.filter(r => r.opId !== opId), restoreError: messageOf(e.error) };
      }),
    },
  },
  states: {
    loading: {
      invoke: {
        src: "fetchArchived",
        onDone: { target: "ready", actions: assign(({ event }) => ({ list: event.output, loadError: null })) },
        onError: { target: "failed", actions: assign(({ event }) => ({ loadError: messageOf(event.error) })) },
      },
    },
    failed: { on: { retry: { target: "loading" } } },
    ready: {
      on: {
        restore: {
          guard: ({ context, event }) => context.list.some(c => c.id === event.id) && !context.restoring.some(r => r.id === event.id),
          actions: [
            assign(({ context, event }) => ({
              restoring: [...context.restoring, { opId: context.nextOpId, id: event.id }],
              nextOpId: context.nextOpId + 1,
              restoreError: null,
            })),
            spawnChild("restoreCard", {
              id: ({ context }) => `${PREFIX}${context.nextOpId - 1}`,
              input: ({ event }) => (event as { type: "restore"; id: number }).id,
            }),
          ],
        },
      },
    },
  },
});
