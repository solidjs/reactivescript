import { assign, fromPromise, setup, enqueueActions, type DoneActorEvent } from "xstate";
import * as api from "./api";
import type { Archived } from "./api";
import { errorMessage } from "./model";

type RestoreOutcome = { id: number; ok: true } | { id: number; ok: false; message: string };

const fetchArchivedLogic = fromPromise<Archived[]>(() => api.fetchArchived());

/** Always resolves, so each restore settles its own row whatever the server says. */
const restoreLogic = fromPromise<RestoreOutcome, { id: number }>(async ({ input }) => {
  try {
    await api.restoreCard(input.id);
    return { id: input.id, ok: true };
  } catch (error) {
    return { id: input.id, ok: false, message: errorMessage(error) };
  }
});

export type ArchiveContext = {
  /** the archive as the server last said it */
  cards: Archived[];
  /** ids with a restore out */
  restoring: number[];
  loadError: string | null;
  restoreError: string | null;
};

export type ArchiveEvent =
  | { type: "retry" }
  | { type: "restore"; id: number }
  | DoneActorEvent<RestoreOutcome, `restore.${number}`>;

export const archiveMachine = setup({
  types: { context: {} as ArchiveContext, events: {} as ArchiveEvent },
  actors: { fetchArchived: fetchArchivedLogic, restore: restoreLogic },
}).createMachine({
  id: "archive",
  context: { cards: [], restoring: [], loadError: null, restoreError: null },
  on: {
    "xstate.done.actor.restore.*": {
      actions: assign(({ context, event }) => {
        const outcome = event.output;
        const restoring = context.restoring.filter(id => id !== outcome.id);
        if (outcome.ok) return { restoring, cards: context.cards.filter(c => c.id !== outcome.id) };
        return { restoring, restoreError: `restore error: ${outcome.message}` };
      }),
    },
  },
  initial: "loading",
  states: {
    loading: {
      invoke: {
        src: "fetchArchived",
        onDone: { target: "ready", actions: assign({ cards: ({ event }) => event.output }) },
        onError: { target: "failed", actions: assign({ loadError: ({ event }) => errorMessage(event.error) }) },
      },
    },
    failed: {
      on: { retry: { target: "loading", actions: assign({ loadError: null }) } },
    },
    ready: {
      on: {
        restore: {
          guard: ({ context, event }) =>
            context.cards.some(c => c.id === event.id) && !context.restoring.includes(event.id),
          actions: enqueueActions(({ context, event, enqueue }) => {
            enqueue.assign({ restoring: [...context.restoring, event.id], restoreError: null });
            enqueue.spawnChild("restore", { id: `restore.${event.id}`, input: { id: event.id } });
          }),
        },
      },
    },
  },
});
