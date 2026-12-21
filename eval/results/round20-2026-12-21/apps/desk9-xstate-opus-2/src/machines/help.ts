import { assign, fromPromise, setup } from "xstate";
import * as api from "../api.js";
import type { Hit, Item } from "../api.js";
import { errorMessage } from "./util";

/** How the help page starts: empty, or as if the user had typed `query` and picked `hitId`. */
export type HelpInput = { query: string; hits: Hit[]; hitId: number } | null;

export type HelpContext = {
  query: string;
  results: Hit[] | null;
  resultsQuery: string;
  searchError: string | null;
  selectedId: number | null;
  item: Item | null;
  itemError: string | null;
};

export type HelpEvent =
  | { type: "query.change"; value: string }
  | { type: "hit.select"; id: number }
  | { type: "item.retry" };

const MIN_QUERY = 2;

const newHit = { guard: "otherHit", target: "loading", reenter: true, actions: "selectHit" } as const;
const newQuery = { target: "route", reenter: true, actions: "setQuery" } as const;

export const helpMachine = setup({
  types: {
    context: {} as HelpContext,
    events: {} as HelpEvent,
    input: {} as HelpInput,
  },
  actors: {
    search: fromPromise(({ input }: { input: string }) => api.search(input)),
    fetchItem: fromPromise(({ input }: { input: number }) => api.fetchItem(input)),
  },
  actions: {
    setQuery: assign({ query: ({ context, event }) => (event.type === "query.change" ? event.value : context.query) }),
    selectHit: assign({
      selectedId: ({ context, event }) => (event.type === "hit.select" ? event.id : context.selectedId),
    }),
  },
  guards: {
    otherHit: ({ context, event }) => event.type === "hit.select" && event.id !== context.selectedId,
    queryEmpty: ({ context }) => context.query.length === 0,
    queryShort: ({ context }) => context.query.length < MIN_QUERY,
  },
}).createMachine({
  id: "help",
  type: "parallel",
  context: ({ input }) => ({
    query: input?.query ?? "",
    results: input ? input.hits : null,
    resultsQuery: input?.query ?? "",
    searchError: null,
    selectedId: input?.hitId ?? null,
    item: null,
    itemError: null,
  }),
  states: {
    search: {
      initial: "route",
      states: {
        route: {
          always: [
            { guard: "queryEmpty", target: "idle" },
            { guard: "queryShort", target: "short" },
            { target: "searching" },
          ],
        },
        idle: { on: { "query.change": newQuery }, entry: assign({ results: null, searchError: null }) },
        short: { on: { "query.change": newQuery }, entry: assign({ results: null, searchError: null }) },
        searching: {
          on: { "query.change": newQuery },
          invoke: {
            src: "search",
            input: ({ context }) => context.query,
            onDone: {
              target: "ready",
              actions: assign({
                results: ({ event }) => event.output,
                resultsQuery: ({ context }) => context.query,
                searchError: null,
              }),
            },
            onError: {
              target: "failed",
              actions: assign({ results: null, searchError: ({ event }) => errorMessage(event.error) }),
            },
          },
        },
        ready: { on: { "query.change": newQuery } },
        failed: { on: { "query.change": newQuery } },
      },
    },
    item: {
      initial: "route",
      states: {
        route: {
          always: [{ guard: ({ context }) => context.selectedId !== null, target: "loading" }, { target: "none" }],
        },
        none: { on: { "hit.select": newHit } },
        loading: {
          on: { "hit.select": newHit },
          entry: assign({ item: null, itemError: null }),
          invoke: {
            src: "fetchItem",
            input: ({ context }) => context.selectedId as number,
            onDone: [
              { guard: ({ event }) => event.output === null, target: "missing" },
              { target: "loaded", actions: assign({ item: ({ event }) => event.output }) },
            ],
            onError: {
              target: "failed",
              actions: assign({ itemError: ({ event }) => errorMessage(event.error) }),
            },
          },
        },
        loaded: { on: { "hit.select": newHit } },
        missing: { on: { "hit.select": newHit } },
        failed: {
          on: { "hit.select": newHit, "item.retry": { target: "loading" } },
        },
      },
    },
  },
});
