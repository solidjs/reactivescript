import { assign, fromPromise, setup, type ActorRefFrom, type SnapshotFrom } from "xstate";
import { fetchChecklist, type Item } from "../api.js";
import { messageOf, nextTicket } from "../model";

/** The selected card's checklist, loaded from the server and refreshed in the background after item writes. */
export const checklistMachine = setup({
  types: {
    context: {} as { cardId: number; data: Item[]; ticket: number; requested: number; error: string | null },
    input: {} as { cardId: number },
    events: {} as { type: "retry" } | { type: "refresh" },
  },
  actors: {
    fetchChecklist: fromPromise<Item[], { cardId: number }>(({ input }) => fetchChecklist(input.cardId)),
  },
  actions: {
    request: assign({ requested: () => nextTicket() }),
  },
}).createMachine({
  id: "checklist",
  context: ({ input }) => ({ cardId: input.cardId, data: [], ticket: 0, requested: 0, error: null }),
  initial: "loading",
  states: {
    loading: {
      entry: "request",
      on: { refresh: { target: "loading", reenter: true } },
      invoke: {
        src: "fetchChecklist",
        input: ({ context }) => ({ cardId: context.cardId }),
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
      on: { refresh: { target: ".refreshing", reenter: true } },
      states: {
        idle: {},
        refreshing: {
          entry: "request",
          invoke: {
            src: "fetchChecklist",
            input: ({ context }) => ({ cardId: context.cardId }),
            onDone: {
              target: "idle",
              actions: assign({ data: ({ event }) => event.output, ticket: ({ context }) => context.requested }),
            },
            onError: { target: "idle" },
          },
        },
      },
    },
  },
});

export type ChecklistRef = ActorRefFrom<typeof checklistMachine>;
export type ChecklistSnapshot = SnapshotFrom<typeof checklistMachine>;
