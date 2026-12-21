import { assign, fromPromise, setup } from "xstate";
import * as api from "../api.js";
import type { Hit, Item } from "../api.js";
import { messageOf } from "./util.js";

export interface HelpSeed {
  query: string;
  hitId: number | null;
}

export const EMPTY_HELP_SEED: HelpSeed = { query: "", hitId: null };

export interface HelpContext {
  query: string;
  hits: Hit[];
  selected: number | null;
  item: Item | null;
  resultsError: string | null;
  itemError: string | null;
}

export type HelpEvent =
  | { type: "query.set"; value: string }
  | { type: "hit.select"; id: number }
  | { type: "item.retry" };

const searchLogic = fromPromise<Hit[], string>(({ input }) => api.search(input));
const itemLogic = fromPromise<Item | null, number>(({ input }) => api.fetchItem(input));

/**
 * Transitions that restart an invoked request are defined on the state that
 * holds it, with sibling targets. A reenter transition on a compound node would
 * also restart its parallel siblings, so the other region would lose its state.
 */
export const helpMachine = setup({
  types: {
    context: {} as HelpContext,
    events: {} as HelpEvent,
    input: {} as HelpSeed,
  },
  actors: { searchLogic, itemLogic },
}).createMachine({
  id: "help",
  type: "parallel",
  context: ({ input }) => ({
    query: input.query,
    hits: [],
    selected: input.hitId,
    item: null,
    resultsError: null,
    itemError: null,
  }),
  states: {
    results: {
      initial: "start",
      on: {
        "query.set": [
          {
            guard: ({ event }) => event.value.length === 0,
            target: ".empty",
            actions: assign({ query: ({ event }) => event.value }),
          },
          {
            guard: ({ event }) => event.value.length === 1,
            target: ".tooShort",
            actions: assign({ query: ({ event }) => event.value }),
          },
          {
            target: ".searching",
            actions: assign({ query: ({ event }) => event.value }),
          },
        ],
      },
      states: {
        start: {
          always: [
            { guard: ({ context }) => context.query.length === 0, target: "empty" },
            { guard: ({ context }) => context.query.length === 1, target: "tooShort" },
            { target: "searching" },
          ],
        },
        empty: {},
        tooShort: {},
        searching: {
          entry: assign({ resultsError: () => null }),
          on: {
            "query.set": [
              {
                guard: ({ event }) => event.value.length === 0,
                target: "empty",
                actions: assign({ query: ({ event }) => event.value }),
              },
              {
                guard: ({ event }) => event.value.length === 1,
                target: "tooShort",
                actions: assign({ query: ({ event }) => event.value }),
              },
              {
                target: "searching",
                reenter: true,
                actions: assign({ query: ({ event }) => event.value }),
              },
            ],
          },
          invoke: {
            src: "searchLogic",
            input: ({ context }) => context.query,
            onDone: {
              target: "shown",
              actions: assign({ hits: ({ event }) => event.output }),
            },
            onError: {
              target: "failed",
              actions: assign({ resultsError: ({ event }) => messageOf(event.error) }),
            },
          },
        },
        shown: {},
        failed: {},
      },
    },
    item: {
      initial: "start",
      on: {
        "hit.select": {
          target: ".loading",
          actions: assign({ selected: ({ event }) => event.id }),
        },
      },
      states: {
        start: {
          always: [
            { guard: ({ context }) => context.selected !== null, target: "loading" },
            { target: "none" },
          ],
        },
        none: {},
        loading: {
          entry: assign({ itemError: () => null }),
          on: {
            "hit.select": {
              target: "loading",
              reenter: true,
              actions: assign({ selected: ({ event }) => event.id }),
            },
          },
          invoke: {
            src: "itemLogic",
            input: ({ context }) => context.selected ?? -1,
            onDone: [
              { guard: ({ event }) => event.output === null, target: "notFound" },
              {
                target: "shown",
                actions: assign({ item: ({ event }) => event.output }),
              },
            ],
            onError: {
              target: "failed",
              actions: assign({ itemError: ({ event }) => messageOf(event.error) }),
            },
          },
        },
        shown: {},
        notFound: {},
        failed: { on: { "item.retry": { target: "loading" } } },
      },
    },
  },
});
