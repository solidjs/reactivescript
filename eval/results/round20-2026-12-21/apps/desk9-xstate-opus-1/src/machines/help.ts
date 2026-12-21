import { assign, fromPromise, setup } from "xstate";
import * as api from "../api.js";
import type { Hit, Item } from "../api.js";
import { errorMessage } from "./mutation";

export type HelpInput = {
  query: string;
  /** results already known for `query`, shown until a fresh search replaces them */
  hits: Hit[] | null;
  selectedId: number | null;
};

export const emptyHelp: HelpInput = { query: "", hits: null, selectedId: null };

export type HelpContext = {
  query: string;
  results: { q: string; hits: Hit[] } | null;
  searchError: string | null;
  selectedId: number | null;
  item: Item | null;
  itemError: string | null;
};

export type HelpEvent =
  | { type: "query.change"; value: string }
  | { type: "hit.select"; id: number }
  | { type: "item.retry" };

export const MIN_QUERY = 2;

export const helpMachine = setup({
  types: {
    context: {} as HelpContext,
    events: {} as HelpEvent,
    input: {} as HelpInput,
  },
  actors: {
    search: fromPromise<Hit[], string>(({ input }) => api.search(input)),
    fetchItem: fromPromise<Item | null, number>(({ input }) => api.fetchItem(input)),
  },
  guards: {
    searchable: ({ context }) => context.query.length >= MIN_QUERY,
    hasSelection: ({ context }) => context.selectedId !== null,
  },
}).createMachine({
  id: "help",
  type: "parallel",
  context: ({ input }) => ({
    query: input.query,
    results: input.hits ? { q: input.query, hits: input.hits } : null,
    searchError: null,
    selectedId: input.selectedId,
    item: null,
    itemError: null,
  }),
  states: {
    search: {
      initial: "init",
      on: {
        "query.change": [
          {
            guard: ({ event }) => event.value.length >= MIN_QUERY,
            target: ".searching",
            actions: assign({ query: ({ event }) => event.value }),
          },
          {
            target: ".idle",
            actions: assign({ query: ({ event }) => event.value, results: null, searchError: null }),
          },
        ],
      },
      states: {
        init: {
          always: [{ guard: "searchable", target: "searching" }, { target: "idle" }],
        },
        /** empty or too short: nothing is asked */
        idle: {},
        searching: {
          entry: assign({ searchError: null }),
          invoke: {
            src: "search",
            input: ({ context }) => context.query,
            onDone: {
              target: "done",
              actions: assign({ results: ({ context, event }) => ({ q: context.query, hits: event.output }) }),
            },
            onError: {
              target: "failed",
              actions: assign({ results: null, searchError: ({ event }) => errorMessage(event.error) }),
            },
          },
        },
        done: {},
        failed: {},
      },
    },
    item: {
      initial: "init",
      on: {
        "hit.select": {
          guard: ({ context, event }) => context.selectedId !== event.id,
          target: ".loading",
          actions: assign({ selectedId: ({ event }) => event.id }),
        },
      },
      states: {
        init: {
          always: [{ guard: "hasSelection", target: "loading" }, { target: "none" }],
        },
        none: {},
        loading: {
          entry: assign({ item: null, itemError: null }),
          invoke: {
            src: "fetchItem",
            input: ({ context }) => context.selectedId ?? -1,
            onDone: [
              { guard: ({ event }) => event.output === null, target: "notFound" },
              { target: "loaded", actions: assign({ item: ({ event }) => event.output }) },
            ],
            onError: {
              target: "failed",
              actions: assign({ itemError: ({ event }) => errorMessage(event.error) }),
            },
          },
        },
        loaded: {},
        notFound: {},
        failed: {
          on: { "item.retry": { target: "loading" } },
        },
      },
    },
  },
});
