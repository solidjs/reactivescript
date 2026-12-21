import { assign, fromPromise, setup } from 'xstate';
import * as api from '../api.js';
import type { Settings, Theme } from '../api.js';
import { errorText } from './errors.js';

export const MAX_NAME = 20;

/** The message for an invalid display name, or `undefined` when the name is valid. */
export function nameError(name: string): string | undefined {
  if (name.trim() === '') return 'Display name is required';
  if (name.length > MAX_NAME) return `Display name must be at most ${MAX_NAME} characters, not ${name.length}`;
  return undefined;
}

type Ctx = {
  saved: Settings | undefined;
  draft: Settings;
  pending: Settings | undefined;
  loadError: string | undefined;
  saveError: string | undefined;
};

type SettingsEvent =
  | { type: 'RETRY' }
  | { type: 'SET_NAME'; value: string }
  | { type: 'SET_THEME'; theme: Theme }
  | { type: 'TOGGLE_DENSITY' }
  | { type: 'SAVE' };

const blank: Settings = { name: '', theme: 'light', density: 'comfortable' };

export const settingsMachine = setup({
  types: {
    context: {} as Ctx,
    events: {} as SettingsEvent,
  },
  actors: {
    loadSettings: fromPromise<Settings, undefined>(() => api.loadSettings()),
    saveSettings: fromPromise<Settings, Settings>(({ input }) => api.saveSettings(input)),
  },
}).createMachine({
  id: 'settings',
  context: { saved: undefined, draft: blank, pending: undefined, loadError: undefined, saveError: undefined },
  initial: 'loading',
  states: {
    loading: {
      invoke: {
        src: 'loadSettings',
        onDone: {
          target: 'ready',
          actions: assign({
            saved: ({ event }) => event.output,
            draft: ({ event }) => ({ ...event.output }),
            loadError: undefined,
          }),
        },
        onError: {
          target: 'loadFailed',
          actions: assign({ loadError: ({ event }) => errorText(event.error) }),
        },
      },
    },
    loadFailed: {
      on: { RETRY: { target: 'loading' } },
    },
    ready: {
      initial: 'idle',
      on: {
        SET_NAME: { actions: assign({ draft: ({ context, event }) => ({ ...context.draft, name: event.value }) }) },
        SET_THEME: { actions: assign({ draft: ({ context, event }) => ({ ...context.draft, theme: event.theme }) }) },
        TOGGLE_DENSITY: {
          actions: assign({
            draft: ({ context }) => ({
              ...context.draft,
              density: context.draft.density === 'compact' ? 'comfortable' : 'compact',
            }),
          }),
        },
      },
      states: {
        idle: {
          on: {
            SAVE: {
              target: 'saving',
              guard: ({ context }) => nameError(context.draft.name) === undefined,
              actions: assign({
                pending: ({ context }) => ({ ...context.draft }),
                saveError: undefined,
              }),
            },
          },
        },
        saving: {
          invoke: {
            src: 'saveSettings',
            input: ({ context }) => context.pending as Settings,
            onDone: {
              target: 'idle',
              actions: assign({ saved: ({ event }) => event.output, pending: undefined }),
            },
            onError: {
              target: 'idle',
              actions: assign({
                pending: undefined,
                saveError: ({ event }) => errorText(event.error),
              }),
            },
          },
        },
      },
    },
  },
});
