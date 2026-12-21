import { assign, fromPromise, setup } from "xstate";
import * as api from "../api.js";
import type { Hit, Item } from "../api.js";
import { messageOf } from "../errors.js";

export type HelpInput = { query: string; hitId: number | null };

export type HelpCtx = {
  query: string;
  hits: Hit[];
  resultsError: string | null;
  selectedId: number | null;
  item: Item | null;
  itemError: string | null;
};

export type HelpEvent =
  | { type: "QUERY"; value: string }
  | { type: "SELECT_HIT"; id: number }
  | { type: "RETRY_ITEM" };

/**
 * The help page. Two regions run side by side: the results for the query, and
 * the item pane for the selected hit. Each restarts its request when its input
 * changes, so an answer for an old query or hit never replaces a newer one.
 */
export const helpMachine = setup({
  types: {
    context: {} as HelpCtx,
    events: {} as HelpEvent,
    input: {} as HelpInput,
  },
  actors: {
    search: fromPromise<Hit[], { q: string }>(({ input }) => api.search(input.q)),
    fetchItem: fromPromise<Item | null, { id: number }>(({ input }) => api.fetchItem(input.id)),
  },
}).createMachine({
  id: "help",
  type: "parallel",
  context: ({ input }) => ({
    query: input.query,
    hits: [],
    resultsError: null,
    selectedId: input.hitId,
    item: null,
    itemError: null,
  }),
  states: {
    results: {
      initial: "boot",
      // Non-reentering transitions to a child; only "searching" restarts its
      // own request (see its own QUERY handler). A reentering transition here
      // would also restart the item region.
      on: {
        QUERY: [
          {
            guard: ({ event }) => event.value.length === 0,
            target: ".idle",
            actions: assign({ query: ({ event }) => event.value, resultsError: null }),
          },
          {
            guard: ({ event }) => event.value.length === 1,
            target: ".short",
            actions: assign({ query: ({ event }) => event.value, resultsError: null }),
          },
          {
            target: ".searching",
            actions: assign({ query: ({ event }) => event.value, resultsError: null }),
          },
        ],
      },
      states: {
        // A query given on entry (a related help hit) is searched at once.
        boot: {
          always: [
            { guard: ({ context }) => context.query.length >= 2, target: "searching" },
            { target: "idle" },
          ],
        },
        idle: {},
        short: {},
        searching: {
          on: {
            QUERY: [
              {
                guard: ({ event }) => event.value.length === 0,
                target: "idle",
                actions: assign({ query: ({ event }) => event.value, resultsError: null }),
              },
              {
                guard: ({ event }) => event.value.length === 1,
                target: "short",
                actions: assign({ query: ({ event }) => event.value, resultsError: null }),
              },
              {
                target: "searching",
                reenter: true,
                actions: assign({ query: ({ event }) => event.value, resultsError: null }),
              },
            ],
          },
          invoke: {
            src: "search",
            input: ({ context }) => ({ q: context.query }),
            onDone: {
              target: "ready",
              actions: assign({ hits: ({ event }) => event.output, resultsError: null }),
            },
            onError: {
              target: "failed",
              actions: assign({ resultsError: ({ event }) => messageOf(event.error) }),
            },
          },
        },
        ready: {},
        failed: {},
      },
    },

    item: {
      initial: "boot",
      on: {
        SELECT_HIT: {
          target: ".loading",
          actions: assign({ selectedId: ({ event }) => event.id, item: null, itemError: null }),
        },
        RETRY_ITEM: {
          target: ".loading",
          actions: assign({ itemError: null }),
        },
      },
      states: {
        boot: {
          always: [
            { guard: ({ context }) => context.selectedId !== null, target: "loading" },
            { target: "none" },
          ],
        },
        none: {},
        loading: {
          // Selecting another hit while an item loads restarts that request.
          on: {
            SELECT_HIT: {
              target: "loading",
              reenter: true,
              actions: assign({ selectedId: ({ event }) => event.id, item: null, itemError: null }),
            },
          },
          invoke: {
            src: "fetchItem",
            input: ({ context }) => ({ id: context.selectedId ?? -1 }),
            onDone: [
              { guard: ({ event }) => event.output === null, target: "notFound" },
              {
                target: "ready",
                actions: assign({ item: ({ event }) => event.output }),
              },
            ],
            onError: {
              target: "failed",
              actions: assign({ itemError: ({ event }) => messageOf(event.error) }),
            },
          },
        },
        ready: {},
        notFound: {},
        failed: {},
      },
    },
  },
});
