import { assign, enqueueActions, fromPromise, setup } from "xstate";
import type { DoneActorEvent, ErrorActorEvent } from "xstate";
import * as api from "./api";
import type { Archived } from "./api";
import { errorMessage } from "./model";

type Restore = { seq: number; id: number; confirmed: boolean };

const restoreLogic = fromPromise<{ seq: number }, Restore>(async ({ input }) => {
  await api.restoreCard(input.id);
  return { seq: input.seq };
});
const fetchArchivedLogic = fromPromise<Archived[]>(() => api.fetchArchived());

type Context = {
  base: Archived[];
  restores: Restore[];
  seq: number;
  loadError: string;
  restoreError: string | null;
};

type Events = { type: "RESTORE"; id: number } | DoneActorEvent<{ seq: number }> | ErrorActorEvent;

const PREFIX = "restore:";

/** the rows as shown: the server's list without the cards being restored */
export const shownArchive = (context: Context): Archived[] => {
  const out = new Set(context.restores.map(r => r.id));
  return context.base.filter(a => !out.has(a.id));
};

function fold(base: Archived[], restores: Restore[]) {
  let i = 0;
  let next = base;
  while (i < restores.length && restores[i].confirmed) {
    const id = restores[i++].id;
    next = next.filter(a => a.id !== id);
  }
  return { base: next, restores: restores.slice(i) };
}

export const archiveMachine = setup({
  types: { context: {} as Context, events: {} as Events },
  actors: { fetchArchived: fetchArchivedLogic, restore: restoreLogic },
  guards: {
    isRestore: ({ event }) => "actorId" in event && event.actorId.startsWith(PREFIX),
  },
}).createMachine({
  id: "archive",
  initial: "loading",
  context: { base: [], restores: [], seq: 0, loadError: "", restoreError: null },
  states: {
    loading: {
      invoke: {
        src: "fetchArchived",
        onDone: { target: "ready", actions: assign({ base: ({ event }) => event.output }) },
        onError: { target: "error", actions: assign({ loadError: ({ event }) => errorMessage(event.error) }) },
      },
    },
    error: {},
    ready: {
      on: {
        RESTORE: {
          actions: enqueueActions(({ context, event, enqueue }) => {
            if (!shownArchive(context).some(a => a.id === event.id)) return;
            const restore: Restore = { seq: context.seq, id: event.id, confirmed: false };
            enqueue.assign({ restores: [...context.restores, restore], seq: context.seq + 1, restoreError: null });
            enqueue.spawnChild("restore", { id: `${PREFIX}${restore.seq}`, input: restore });
          }),
        },
        "xstate.done.actor.*": {
          guard: "isRestore",
          actions: assign(({ context, event }) => {
            const { seq } = (event as DoneActorEvent<{ seq: number }>).output;
            return fold(context.base, context.restores.map(r => (r.seq === seq ? { ...r, confirmed: true } : r)));
          }),
        },
        "xstate.error.actor.*": {
          guard: "isRestore",
          actions: assign(({ context, event }) => {
            const e = event as ErrorActorEvent;
            const seq = Number(e.actorId.slice(PREFIX.length));
            return {
              ...fold(context.base, context.restores.filter(r => r.seq !== seq)),
              restoreError: errorMessage(e.error),
            };
          }),
        },
      },
    },
  },
});
