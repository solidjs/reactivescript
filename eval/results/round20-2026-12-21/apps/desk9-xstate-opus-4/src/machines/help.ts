import { assign, fromPromise, setup } from "xstate";
import { fetchItem, search } from "../api.js";
import type { Hit, Item } from "../api.js";
import { errorMessage } from "./mutation";

export const MIN_QUERY = 2;

export type HelpInput = { query: string; hitId: number | null };

type Context = {
  query: string;
  /** the last results that arrived, with the query they answer */
  results: { q: string; hits: Hit[] } | null;
  searchError: string | null;
  selectedId: number | null;
  item: Item | null;
  itemError: string | null;
};

type Event =
  | { type: "query.change"; value: string }
  | { type: "hit.select"; id: number }
  | { type: "item.retry" };

export const searchTerm = (query: string) => query.trim();

export const helpMachine = setup({
  types: { context: {} as Context, events: {} as Event, input: {} as HelpInput },
  actors: {
    search: fromPromise<Hit[], { q: string }>(({ input }) => search(input.q)),
    fetchItem: fromPromise<Item | null, { id: number }>(({ input }) => fetchItem(input.id)),
  },
  guards: {
    searchable: ({ context }) => searchTerm(context.query).length >= MIN_QUERY,
    hasSelection: ({ context }) => context.selectedId !== null,
  },
}).createMachine({
  id: "help",
  type: "parallel",
  context: ({ input }) => ({
    query: input.query,
    results: null,
    searchError: null,
    selectedId: input.hitId,
    item: null,
    itemError: null,
  }),
  states: {
    search: {
      initial: "init",
      on: {
        "query.change": [
          {
            guard: ({ context, event }) => searchTerm(event.value) === searchTerm(context.query),
            actions: assign(({ event }) => ({ query: event.value })),
          },
          {
            guard: ({ event }) => searchTerm(event.value).length >= MIN_QUERY,
            target: ".searching",
            actions: assign(({ event }) => ({ query: event.value })),
          },
          {
            target: ".idle",
            actions: assign(({ event }) => ({ query: event.value, results: null, searchError: null })),
          },
        ],
      },
      states: {
        init: {
          always: [{ guard: "searchable", target: "searching" }, { target: "idle" }],
        },
        idle: {},
        searching: {
          entry: assign({ searchError: null }),
          invoke: {
            src: "search",
            input: ({ context }) => ({ q: searchTerm(context.query) }),
            onDone: {
              target: "done",
              actions: assign(({ context, event }) => ({ results: { q: searchTerm(context.query), hits: event.output } })),
            },
            onError: {
              target: "failed",
              actions: assign(({ event }) => ({ searchError: errorMessage(event.error) })),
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
          target: ".loading",
          actions: assign(({ event }) => ({ selectedId: event.id })),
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
            input: ({ context }) => ({ id: context.selectedId ?? -1 }),
            onDone: [
              { guard: ({ event }) => event.output === null, target: "notFound" },
              { target: "loaded", actions: assign(({ event }) => ({ item: event.output })) },
            ],
            onError: {
              target: "failed",
              actions: assign(({ event }) => ({ itemError: errorMessage(event.error) })),
            },
          },
        },
        loaded: {},
        notFound: {},
        failed: {
          on: { "item.retry": "loading" },
        },
      },
    },
  },
});
