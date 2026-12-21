import { assign, fromPromise, setup } from "xstate";
import * as api from "./api.js";
import type { Archived } from "./api.js";
import { messageOf } from "./model";

type Restoring = { seq: number; id: number };

export type ArchiveContext = {
  archived: Archived[] | null;
  loadError?: string;
  restoring: Restoring[];
  restoreError?: string;
  nextSeq: number;
};

type DoneEv = { type: string; actorId: string; output: unknown };
type ErrEv = { type: string; actorId: string; error: unknown };

export type ArchiveEvent =
  | { type: "RESTORE"; id: number }
  | { type: `xstate.done.actor.${string}`; actorId: string; output: unknown }
  | { type: `xstate.error.actor.${string}`; actorId: string; error: unknown };

const seqOf = (actorId: string) => Number(actorId.slice("restore:".length));
const isRestore = (e: unknown) => (e as DoneEv).actorId.startsWith("restore:");

export const archiveMachine = setup({
  types: {
    context: {} as ArchiveContext,
    events: {} as ArchiveEvent,
  },
  actors: {
    fetchArchived: fromPromise<Archived[]>(() => api.fetchArchived()),
    restoreCard: fromPromise<{ id: number }, { id: number }>(({ input }) => api.restoreCard(input.id)),
  },
}).createMachine({
  id: "archive",
  context: { archived: null, restoring: [], nextSeq: 1 },
  initial: "loading",
  states: {
    loading: {
      invoke: {
        src: "fetchArchived",
        onDone: { target: "ready", actions: assign({ archived: ({ event }) => event.output }) },
        onError: { target: "failed", actions: assign({ loadError: ({ event }) => messageOf(event.error) }) },
      },
    },
    ready: {},
    failed: {},
  },
  on: {
    RESTORE: {
      guard: ({ context, event }) =>
        context.archived !== null &&
        context.archived.some(a => a.id === event.id) &&
        !context.restoring.some(r => r.id === event.id),
      actions: assign(({ context, event, spawn }) => {
        const seq = context.nextSeq;
        spawn("restoreCard", { id: `restore:${seq}`, input: { id: event.id } });
        return {
          nextSeq: seq + 1,
          restoring: [...context.restoring, { seq, id: event.id }],
          restoreError: undefined,
        };
      }),
    },
    "xstate.done.actor.*": {
      guard: ({ event }) => isRestore(event),
      actions: assign(({ context, event }) => {
        const seq = seqOf((event as DoneEv).actorId);
        const r = context.restoring.find(x => x.seq === seq);
        if (!r) return {};
        return {
          archived: context.archived?.filter(a => a.id !== r.id) ?? null,
          restoring: context.restoring.filter(x => x.seq !== seq),
        };
      }),
    },
    "xstate.error.actor.*": {
      guard: ({ event }) => isRestore(event),
      actions: assign(({ context, event }) => {
        const e = event as ErrEv;
        const seq = seqOf(e.actorId);
        return {
          restoring: context.restoring.filter(x => x.seq !== seq),
          restoreError: messageOf(e.error),
        };
      }),
    },
  },
});
