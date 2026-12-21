import { assign, fromPromise, setup } from "xstate";
import * as api from "../api.js";
import type { Hit, Item } from "../api.js";
import { errorMessage } from "./request";

export const MIN_QUERY = 2;

export type HelpInput = { query: string; selectedId: number | null };

export type HelpContext = {
  query: string;
  /** the results on screen and the query they answer */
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

export const helpMachine = setup({
  types: {
    context: {} as HelpContext,
    events: {} as HelpEvent,
    input: {} as HelpInput,
  },
  actors: {
    search: fromPromise<Hit[], { q: string }>(({ input }) => api.search(input.q)),
    fetchItem: fromPromise<Item | null, { id: number }>(({ input }) => api.fetchItem(input.id)),
  },
  guards: {
    isEmpty: ({ context }) => context.query === "",
    isTooShort: ({ context }) => context.query.length < MIN_QUERY,
    hasSelection: ({ context }) => context.selectedId !== null,
    isOtherHit: ({ context, event }) => event.type === "hit.select" && event.id !== context.selectedId,
  },
}).createMachine({
  id: "help",
  type: "parallel",
  context: ({ input }) => ({
    query: input.query,
    results: null,
    searchError: null,
    selectedId: input.selectedId,
    item: null,
    itemError: null,
  }),
  states: {
    search: {
      initial: "route",
      on: {
        "query.change": {
          target: ".route",
          actions: assign({ query: ({ event }) => event.value }),
        },
      },
      states: {
        route: {
          always: [
            { guard: "isEmpty", target: "empty" },
            { guard: "isTooShort", target: "tooShort" },
            { target: "searching" },
          ],
        },
        empty: { entry: assign({ results: null, searchError: null }) },
        tooShort: { entry: assign({ results: null, searchError: null }) },
        searching: {
          invoke: {
            src: "search",
            input: ({ context }) => ({ q: context.query }),
            onDone: {
              target: "shown",
              actions: assign({
                results: ({ context, event }) => ({ q: context.query, hits: event.output }),
                searchError: null,
              }),
            },
            onError: {
              target: "failed",
              actions: assign({ results: null, searchError: ({ event }) => errorMessage(event.error) }),
            },
          },
        },
        shown: {},
        failed: {},
      },
    },
    item: {
      initial: "route",
      on: {
        "hit.select": {
          guard: "isOtherHit",
          target: ".loading",
          actions: assign({ selectedId: ({ event }) => event.id }),
        },
      },
      states: {
        route: {
          always: [{ guard: "hasSelection", target: "loading" }, { target: "none" }],
        },
        none: {},
        loading: {
          entry: assign({ item: null, itemError: null }),
          invoke: {
            src: "fetchItem",
            input: ({ context }) => ({ id: context.selectedId ?? 0 }),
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
