import { assign, fromPromise, setup, type ActorRefFrom, type SnapshotFrom } from "xstate";
import { fetchCards, type Card, type Column } from "../api.js";
import { messageOf, nextTicket } from "../model";

/**
 * One board column, loaded from the server. Once loaded it can be refreshed in the background (after a write, since
 * others work on the same board): the cards stay on screen meanwhile, a newer refresh supersedes an older one, and a
 * failed refresh keeps what was shown.
 */
export const columnMachine = setup({
  types: {
    context: {} as { column: Column; data: Card[]; ticket: number; requested: number; error: string | null },
    input: {} as { column: Column },
    events: {} as { type: "retry" } | { type: "refresh" },
  },
  actors: {
    fetchCards: fromPromise<Card[], { column: Column }>(({ input }) => fetchCards(input.column)),
  },
  actions: {
    request: assign({ requested: () => nextTicket() }),
  },
}).createMachine({
  id: "column",
  context: ({ input }) => ({ column: input.column, data: [], ticket: 0, requested: 0, error: null }),
  initial: "loading",
  states: {
    loading: {
      entry: "request",
      on: { refresh: { target: "loading", reenter: true } },
      invoke: {
        src: "fetchCards",
        input: ({ context }) => ({ column: context.column }),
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
            src: "fetchCards",
            input: ({ context }) => ({ column: context.column }),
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

export type ColumnRef = ActorRefFrom<typeof columnMachine>;
export type ColumnSnapshot = SnapshotFrom<typeof columnMachine>;
