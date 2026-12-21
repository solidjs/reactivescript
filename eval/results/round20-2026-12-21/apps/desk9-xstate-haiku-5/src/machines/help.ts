import { assign, fromPromise, setup } from 'xstate';
import * as api from '../api.js';
import type { Hit, Item } from '../api.js';
import { errorText } from './errors.js';

export type HelpInput = { query: string; hitId?: number };

type Ctx = {
  query: string;
  results: Hit[];
  resultsFor: string;
  selectedId: number | undefined;
  item: Item | undefined;
  searchError: string | undefined;
  itemError: string | undefined;
};

type HelpEvent = { type: 'SET_QUERY'; value: string } | { type: 'SELECT_HIT'; id: number } | { type: 'RETRY_ITEM' };

/** The help catalogue page: a search region and an item region, both driven by events. */
export const helpMachine = setup({
  types: {
    context: {} as Ctx,
    events: {} as HelpEvent,
    input: {} as HelpInput,
  },
  actors: {
    runSearch: fromPromise<Hit[], { query: string }>(({ input }) => api.search(input.query)),
    fetchItem: fromPromise<Item | null, { id: number }>(({ input }) => api.fetchItem(input.id)),
  },
}).createMachine({
  id: 'help',
  type: 'parallel',
  context: ({ input }) => ({
    query: input.query,
    results: [],
    resultsFor: '',
    selectedId: input.hitId,
    item: undefined,
    searchError: undefined,
    itemError: undefined,
  }),
  states: {
    search: {
      initial: 'start',
      on: {
        SET_QUERY: [
          {
            guard: ({ event }) => event.value.length === 0,
            target: '.idle',
            actions: assign({ query: ({ event }) => event.value, results: [], resultsFor: '', searchError: undefined }),
          },
          {
            guard: ({ event }) => event.value.length === 1,
            target: '.tooShort',
            actions: assign({ query: ({ event }) => event.value, results: [], resultsFor: '', searchError: undefined }),
          },
          {
            target: '.searching',
            reenter: true,
            actions: assign({ query: ({ event }) => event.value, searchError: undefined }),
          },
        ],
      },
      states: {
        start: {
          always: [
            { guard: ({ context }) => context.query.length >= 2, target: 'searching' },
            { guard: ({ context }) => context.query.length === 1, target: 'tooShort' },
            { target: 'idle' },
          ],
        },
        idle: {},
        tooShort: {},
        searching: {
          invoke: {
            src: 'runSearch',
            input: ({ context }) => ({ query: context.query }),
            onDone: {
              target: 'results',
              actions: assign({
                results: ({ event }) => event.output,
                resultsFor: ({ context }) => context.query,
              }),
            },
            onError: {
              target: 'failed',
              actions: assign({
                results: [],
                searchError: ({ event }) => errorText(event.error),
              }),
            },
          },
        },
        results: {},
        failed: {},
      },
    },

    item: {
      initial: 'start',
      on: {
        SELECT_HIT: {
          target: '.loading',
          reenter: true,
          actions: assign({ selectedId: ({ event }) => event.id, item: undefined, itemError: undefined }),
        },
        RETRY_ITEM: {
          target: '.loading',
          reenter: true,
          actions: assign({ itemError: undefined }),
        },
      },
      states: {
        start: {
          always: [
            { guard: ({ context }) => context.selectedId !== undefined, target: 'loading' },
            { target: 'none' },
          ],
        },
        none: {},
        loading: {
          invoke: {
            src: 'fetchItem',
            input: ({ context }) => ({ id: context.selectedId as number }),
            onDone: [
              { guard: ({ event }) => event.output === null, target: 'notFound' },
              { target: 'shown', actions: assign({ item: ({ event }) => event.output ?? undefined }) },
            ],
            onError: {
              target: 'failed',
              actions: assign({ itemError: ({ event }) => errorText(event.error) }),
            },
          },
        },
        shown: {},
        notFound: {},
        failed: {},
      },
    },
  },
});
