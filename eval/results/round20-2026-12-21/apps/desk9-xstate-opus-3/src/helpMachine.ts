import { assign, fromPromise, setup } from "xstate";
import * as api from "./api.js";
import type { Hit, Item } from "./api.js";
import { errorMessage } from "./request";

/** How the help page opens: empty from its tab, or with a query, its hits and a hit picked (from related help). */
export type HelpInput = { query: string; hits: Hit[] | null; selectedId: number | null };

export const EMPTY_HELP: HelpInput = { query: "", hits: null, selectedId: null };

export const MIN_QUERY = 2;

interface HelpContext {
  query: string;
  /** the results on screen and the query they answer */
  results: { q: string; hits: Hit[] } | null;
  searchError: string | null;
  selectedId: number | null;
  item: Item | null;
  itemError: string | null;
}

type HelpEvent =
  | { type: "query.change"; value: string }
  | { type: "hit.select"; id: number }
  | { type: "item.retry" };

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
      initial: "starting",
      on: {
        "query.change": [
          {
            guard: ({ event }) => event.value === "",
            target: ".empty",
            actions: assign({ query: "", results: null, searchError: null }),
          },
          {
            guard: ({ event }) => event.value.length < MIN_QUERY,
            target: ".tooShort",
            actions: assign({ query: ({ event }) => event.value, results: null, searchError: null }),
          },
          {
            // a new query cancels the search in flight: only the latest answer is shown
            target: ".searching",
            actions: assign({ query: ({ event }) => event.value, searchError: null }),
          },
        ],
      },
      states: {
        starting: {
          always: [
            { guard: ({ context }) => context.results !== null, target: "ready" },
            { guard: ({ context }) => context.query === "", target: "empty" },
            { guard: ({ context }) => context.query.length < MIN_QUERY, target: "tooShort" },
            { target: "searching" },
          ],
        },
        empty: {},
        tooShort: {},
        searching: {
          invoke: {
            src: "search",
            input: ({ context }) => context.query,
            onDone: {
              target: "ready",
              actions: assign({ results: ({ context, event }) => ({ q: context.query, hits: event.output }) }),
            },
            onError: {
              target: "failed",
              actions: assign({ results: null, searchError: ({ event }) => errorMessage(event.error) }),
            },
          },
        },
        ready: {},
        failed: {},
      },
    },
    item: {
      initial: "starting",
      on: {
        "hit.select": {
          guard: ({ context, event }) => context.selectedId !== event.id,
          target: ".loading",
          actions: assign({ selectedId: ({ event }) => event.id }),
        },
      },
      states: {
        starting: {
          always: [{ guard: ({ context }) => context.selectedId !== null, target: "loading" }, { target: "none" }],
        },
        none: {},
        loading: {
          entry: assign({ item: null, itemError: null }),
          invoke: {
            src: "fetchItem",
            input: ({ context }) => context.selectedId ?? 0,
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
          on: { "item.retry": "loading" },
        },
      },
    },
  },
});
