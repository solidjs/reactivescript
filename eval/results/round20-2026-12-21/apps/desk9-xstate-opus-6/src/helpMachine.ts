import { assign, setup } from "xstate";
import type { Hit, Item } from "./api.js";
import { errorMessage, fetchItemLogic, searchLogic } from "./requests";

export type HelpInput = {
  query: string;
  /** results already known for `query` (from an issue's related help) */
  hits: Hit[] | null;
  selectedId: number | null;
};

export const emptyHelp: HelpInput = { query: "", hits: null, selectedId: null };

export type HelpContext = {
  query: string;
  /** the results on screen and the query they answer */
  hits: Hit[] | null;
  hitsFor: string;
  searchError: string;
  selectedId: number | null;
  item: Item | null;
  itemError: string;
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
  actors: { search: searchLogic, fetchItem: fetchItemLogic },
  guards: {
    queryEmpty: ({ context }) => context.query === "",
    queryTooShort: ({ context }) => context.query.length < 2,
    hasResultsForQuery: ({ context }) => context.hits !== null && context.hitsFor === context.query,
    hasSelection: ({ context }) => context.selectedId !== null,
  },
}).createMachine({
  id: "help",
  type: "parallel",
  context: ({ input }) => ({
    query: input.query,
    hits: input.hits,
    hitsFor: input.hits ? input.query : "",
    searchError: "",
    selectedId: input.selectedId,
    item: null,
    itemError: "",
  }),
  states: {
    search: {
      initial: "starting",
      on: {
        "query.change": {
          target: ".deciding",
          actions: assign({ query: ({ event }) => event.value }),
        },
      },
      states: {
        starting: {
          always: [{ guard: "hasResultsForQuery", target: "done" }, { target: "deciding" }],
        },
        deciding: {
          always: [
            { guard: "queryEmpty", target: "empty" },
            { guard: "queryTooShort", target: "tooShort" },
            { target: "searching" },
          ],
        },
        empty: { entry: assign({ hits: null, hitsFor: "", searchError: "" }) },
        tooShort: { entry: assign({ hits: null, hitsFor: "", searchError: "" }) },
        searching: {
          // results already on screen stay there until these replace them
          invoke: {
            src: "search",
            input: ({ context }) => ({ q: context.query }),
            onDone: {
              target: "done",
              actions: assign({
                hits: ({ event }) => event.output,
                hitsFor: ({ context }) => context.query,
                searchError: "",
              }),
            },
            onError: {
              target: "failed",
              actions: assign({ hits: null, hitsFor: "", searchError: ({ event }) => errorMessage(event.error) }),
            },
          },
        },
        done: {},
        failed: {},
      },
    },
    item: {
      initial: "deciding",
      on: {
        "hit.select": {
          guard: ({ context, event }) => context.selectedId !== event.id,
          target: ".loading",
          actions: assign({ selectedId: ({ event }) => event.id }),
        },
      },
      states: {
        deciding: {
          always: [{ guard: "hasSelection", target: "loading" }, { target: "none" }],
        },
        none: {},
        loading: {
          on: {
            "hit.select": {
              guard: ({ context, event }) => context.selectedId !== event.id,
              target: "loading",
              reenter: true,
              actions: assign({ selectedId: ({ event }) => event.id }),
            },
          },
          entry: assign({ item: null, itemError: "" }),
          invoke: {
            src: "fetchItem",
            input: ({ context }) => ({ id: context.selectedId! }),
            onDone: { target: "answered", actions: assign({ item: ({ event }) => event.output }) },
            onError: { target: "failed", actions: assign({ itemError: ({ event }) => errorMessage(event.error) }) },
          },
        },
        answered: {},
        failed: {
          on: { "item.retry": "loading" },
        },
      },
    },
  },
});
