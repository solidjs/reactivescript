import { assign, fromPromise, setup } from 'xstate';
import * as api from '../api';
import type { Hit, Item } from '../api';
import { messageOf } from './util';

export type HelpInput = { query?: string; selectId?: number };

type Ctx = {
  query: string;
  results: Hit[];
  resultsFor: string;
  selectedId?: number;
  item?: Item;
  itemError?: string;
  searchError?: string;
};

type Ev = { type: 'QUERY'; value: string } | { type: 'SELECT'; id: number } | { type: 'RETRY_ITEM' };

/** the help page: a search region and an item region, both driven by the query and the selection */
export const helpMachine = setup({
  types: {
    context: {} as Ctx,
    events: {} as Ev,
    input: {} as HelpInput,
  },
  actors: {
    search: fromPromise<Hit[], { q: string }>(({ input }) => api.search(input.q)),
    fetchItem: fromPromise<Item | null, { id: number }>(({ input }) => api.fetchItem(input.id)),
  },
}).createMachine({
  id: 'help',
  type: 'parallel',
  context: ({ input }) => ({
    query: input.query ?? '',
    results: [],
    resultsFor: '',
    selectedId: input.selectId,
  }),
  states: {
    search: {
      initial: 'start',
      on: {
        QUERY: {
          target: '.start',
          actions: assign({ query: ({ event }) => event.value }),
        },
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
            src: 'search',
            input: ({ context }) => ({ q: context.query }),
            onDone: {
              target: 'ready',
              actions: assign({
                results: ({ event }) => event.output,
                resultsFor: ({ context }) => context.query,
              }),
            },
            onError: {
              target: 'failed',
              actions: assign({ searchError: ({ event }) => `search failed: ${messageOf(event.error)}` }),
            },
          },
        },
        ready: {},
        failed: {},
      },
    },
    item: {
      initial: 'none',
      on: {
        SELECT: {
          target: '.loading',
          actions: assign({
            selectedId: ({ event }) => event.id,
            item: undefined,
            itemError: undefined,
          }),
        },
        RETRY_ITEM: { target: '.loading' },
      },
      states: {
        none: {
          always: { guard: ({ context }) => context.selectedId !== undefined, target: 'loading' },
        },
        loading: {
          invoke: {
            src: 'fetchItem',
            input: ({ context }) => ({ id: context.selectedId ?? 0 }),
            onDone: [
              { guard: ({ event }) => event.output === null, target: 'notFound' },
              {
                target: 'loaded',
                actions: assign({ item: ({ event }) => event.output ?? undefined }),
              },
            ],
            onError: {
              target: 'failed',
              actions: assign({ itemError: ({ event }) => `failed: ${messageOf(event.error)}` }),
            },
          },
        },
        loaded: {},
        notFound: {},
        failed: {},
      },
    },
  },
});
