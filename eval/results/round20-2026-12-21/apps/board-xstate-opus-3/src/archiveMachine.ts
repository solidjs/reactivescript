import { assign, enqueueActions, fromPromise, setup } from "xstate";
import * as api from "./api.js";
import type { Archived } from "./api";
import { messageOf, requestMachine, type RequestEvent } from "./request";

type Restore = { opId: number; id: number };

export type ArchiveContext = {
  archived: Archived[];
  restores: Restore[];
  nextOpId: number;
  loadError: string | null;
  restoreError: string | null;
};

export type ArchiveEvent = { type: "retry" } | { type: "restore"; id: number } | RequestEvent;

/** The rows as shown: the archive without the cards being restored. */
export const shownArchive = (context: ArchiveContext) =>
  context.archived.filter(a => !context.restores.some(r => r.id === a.id));

export const archiveMachine = setup({
  types: {
    context: {} as ArchiveContext,
    events: {} as ArchiveEvent,
  },
  actors: {
    fetchArchived: fromPromise<Archived[]>(() => api.fetchArchived()),
    request: requestMachine,
  },
}).createMachine({
  id: "archive",
  context: { archived: [], restores: [], nextOpId: 1, loadError: null, restoreError: null },
  initial: "loading",
  on: {
    "request.ok": {
      actions: assign(({ context, event }) => {
        const r = context.restores.find(x => x.opId === event.opId);
        if (!r) return {};
        return {
          restores: context.restores.filter(x => x.opId !== event.opId),
          archived: context.archived.filter(a => a.id !== r.id),
        };
      }),
    },
    "request.failed": {
      actions: assign(({ context, event }) => {
        if (!context.restores.some(x => x.opId === event.opId)) return {};
        return {
          restores: context.restores.filter(x => x.opId !== event.opId),
          restoreError: event.message,
        };
      }),
    },
  },
  states: {
    loading: {
      invoke: {
        src: "fetchArchived",
        onDone: { target: "loaded", actions: assign({ archived: ({ event }) => event.output }) },
        onError: { target: "failed", actions: assign({ loadError: ({ event }) => messageOf(event.error) }) },
      },
    },
    failed: {
      on: { retry: { target: "loading", actions: assign({ loadError: null }) } },
    },
    loaded: {
      on: {
        restore: {
          guard: ({ context, event }) => shownArchive(context).some(a => a.id === event.id),
          actions: enqueueActions(({ context, event, enqueue }) => {
            const opId = context.nextOpId;
            const id = event.id;
            enqueue.assign({ restoreError: null, nextOpId: opId + 1, restores: [...context.restores, { opId, id }] });
            enqueue.spawnChild("request", { id: `restore-${opId}`, input: { opId, send: () => api.restoreCard(id) } });
          }),
        },
      },
    },
  },
});
