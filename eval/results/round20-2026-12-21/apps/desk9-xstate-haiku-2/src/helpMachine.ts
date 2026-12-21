import { assign, fromPromise, setup } from 'xstate';
import * as api from './api.js';
import type { Hit, Item } from './api.js';
import { errorMessage } from './errors';

export type HelpInput = { query: string; selectedId?: number };

export type ResultsState = {
  status: 'idle' | 'short' | 'searching' | 'ok' | 'failed';
  resultsFor: string;
  hits: Hit[];
  message?: string;
};

export type ItemState = {
  status: 'idle' | 'loading' | 'ok' | 'notFound' | 'failed';
  item?: Item;
  message?: string;
};

export type HelpContext = {
  query: string;
  selectedId: number | undefined;
  results: ResultsState;
  item: ItemState;
};

export type HelpEvent =
  | { type: 'QUERY'; value: string }
  | { type: 'SELECT_HIT'; id: number }
  | { type: 'RETRY_ITEM' };

function itemFromAnswer(answer: Item | null): ItemState {
  return answer === null ? { status: 'notFound' } : { status: 'ok', item: answer };
}

export const helpMachine = setup({
  types: {
    context: {} as HelpContext,
    events: {} as HelpEvent,
    input: {} as HelpInput,
  },
  actors: {
    searchHelp: fromPromise<Hit[], string>(({ input }) => api.search(input)),
    loadItem: fromPromise<Item | null, number>(({ input }) => api.fetchItem(input)),
  },
  guards: {
    hasSelection: ({ context }) => context.selectedId !== undefined,
  },
}).createMachine({
  id: 'help',
  type: 'parallel',
  context: ({ input }) => ({
    query: input.query,
    selectedId: input.selectedId,
    results: { status: 'idle', resultsFor: '', hits: [] },
    item: { status: 'idle' },
  }),
  states: {
    results: {
      initial: 'evaluate',
      on: {
        QUERY: {
          target: '.evaluate',
          actions: assign({ query: ({ event }) => event.value }),
        },
      },
      states: {
        evaluate: {
          always: [
            {
              guard: ({ context }) => context.query.length === 0,
              target: 'idle',
              actions: assign({ results: () => ({ status: 'idle' as const, resultsFor: '', hits: [] }) }),
            },
            {
              guard: ({ context }) => context.query.length === 1,
              target: 'short',
              actions: assign({ results: () => ({ status: 'short' as const, resultsFor: '', hits: [] }) }),
            },
            { target: 'searching' },
          ],
        },
        idle: {},
        short: {},
        searching: {
          entry: assign({
            results: ({ context }) => ({ ...context.results, status: 'searching' as const }),
          }),
          invoke: {
            src: 'searchHelp',
            input: ({ context }) => context.query,
            onDone: {
              target: 'ok',
              actions: assign({
                results: ({ context, event }) => ({
                  status: 'ok' as const,
                  resultsFor: context.query,
                  hits: event.output,
                }),
              }),
            },
            onError: {
              target: 'failed',
              actions: assign({
                results: ({ event }) => ({
                  status: 'failed' as const,
                  resultsFor: '',
                  hits: [],
                  message: errorMessage(event.error),
                }),
              }),
            },
          },
        },
        ok: {},
        failed: {},
      },
    },
    item: {
      initial: 'idle',
      on: {
        SELECT_HIT: {
          target: '.picking',
          actions: assign({ selectedId: ({ event }) => event.id }),
        },
        RETRY_ITEM: { target: '.picking' },
      },
      states: {
        idle: {
          always: { guard: 'hasSelection', target: 'fetching' },
        },
        picking: {
          always: { target: 'fetching' },
        },
        fetching: {
          entry: assign({ item: () => ({ status: 'loading' as const }) }),
          invoke: {
            src: 'loadItem',
            input: ({ context }) => context.selectedId as number,
            onDone: {
              target: 'settled',
              actions: assign({ item: ({ event }) => itemFromAnswer(event.output) }),
            },
            onError: {
              target: 'settled',
              actions: assign({
                item: ({ event }) => ({ status: 'failed' as const, message: errorMessage(event.error) }),
              }),
            },
          },
        },
        settled: {},
      },
    },
  },
});
