import { assign, fromPromise, setup } from "xstate";
import * as api from "../api.js";
import type { Hit, Item } from "../api.js";
import { errorMessage } from "./request";

/** A help page opened from elsewhere: the query, and the hit to select. */
export type HelpSeed = { query: string; hit: Hit };

export const helpMachine = setup({
  types: {
    input: {} as { seed: HelpSeed | null },
    context: {} as {
      query: string;
      hits: Hit[];
      searchError: string | null;
      selectedId: number;
      item: Item | null;
      itemError: string | null;
    },
    events: {} as
      | { type: "QUERY"; q: string }
      | { type: "SELECT_HIT"; id: number }
      | { type: "RETRY_ITEM" },
  },
  actors: {
    search: fromPromise(({ input }: { input: string }) => api.search(input)),
    fetchItem: fromPromise(({ input }: { input: number }) => api.fetchItem(input)),
  },
  guards: {
    hasSeed: ({ context }) => context.selectedId !== 0,
  },
}).createMachine({
  id: "help",
  type: "parallel",
  context: ({ input }) => ({
    query: input.seed?.query ?? "",
    hits: [],
    searchError: null,
    selectedId: input.seed?.hit.id ?? 0,
    item: null,
    itemError: null,
  }),
  states: {
    // Each region with reenter transitions sits inside one compound child, so a
    // reenter restarts only that region and not the whole parallel root.
    search: {
      initial: "session",
      states: {
        session: {
          initial: "start",
          on: {
            QUERY: [
              {
                guard: ({ event }) => event.q.length === 0,
                target: ".idle",
                actions: assign({ query: "", hits: () => [], searchError: () => null }),
              },
              {
                guard: ({ event }) => event.q.length === 1,
                target: ".short",
                actions: assign({ query: ({ event }) => event.q, searchError: () => null }),
              },
              {
                target: ".searching",
                reenter: true,
                actions: assign({ query: ({ event }) => event.q, searchError: () => null }),
              },
            ],
          },
          states: {
            start: {
              always: [
                { guard: ({ context }) => context.query.length >= 2, target: "searching" },
                { guard: ({ context }) => context.query.length === 1, target: "short" },
                { target: "idle" },
              ],
            },
            idle: {},
            short: {},
            searching: {
              invoke: {
                src: "search",
                input: ({ context }) => context.query,
                onDone: {
                  target: "done",
                  actions: assign({ hits: ({ event }) => event.output }),
                },
                onError: {
                  target: "failed",
                  actions: assign({
                    hits: () => [],
                    searchError: ({ event }) => errorMessage(event.error),
                  }),
                },
              },
            },
            done: {},
            failed: {},
          },
        },
      },
    },
    item: {
      initial: "box",
      states: {
        box: {
          initial: "start",
          on: {
            SELECT_HIT: {
              target: ".loading",
              reenter: true,
              actions: assign({ selectedId: ({ event }) => event.id, itemError: () => null }),
            },
            RETRY_ITEM: {
              target: ".loading",
              reenter: true,
              actions: assign({ itemError: () => null }),
            },
          },
          states: {
            start: {
              always: [{ guard: "hasSeed", target: "loading" }, { target: "none" }],
            },
            none: {},
            loading: {
              invoke: {
                src: "fetchItem",
                input: ({ context }) => context.selectedId,
                onDone: [
                  { guard: ({ event }) => event.output === null, target: "notFound" },
                  {
                    target: "shown",
                    actions: assign({ item: ({ event }) => event.output }),
                  },
                ],
                onError: {
                  target: "failed",
                  actions: assign({ itemError: ({ event }) => errorMessage(event.error) }),
                },
              },
            },
            shown: {},
            notFound: {},
            failed: {},
          },
        },
      },
    },
  },
});
