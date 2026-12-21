import { assign, fromPromise, setup } from 'xstate';
import * as api from '../api';
import type { Settings, Theme } from '../api';
import { messageOf } from './util';

export const NAME_LIMIT = 20;

/** the message for an invalid display name, or undefined when the name is valid */
export function nameError(name: string): string | undefined {
  if (name.trim() === '') return 'Display name is required';
  if (name.length > NAME_LIMIT) return `Display name must be at most ${NAME_LIMIT} characters, not ${name.length}`;
  return undefined;
}

const blank: Settings = { name: '', theme: 'light', density: 'comfortable' };

type Ctx = {
  saved?: Settings;
  draft: Settings;
  pending: Settings;
  loadError?: string;
  saveError?: string;
};

type Ev =
  | { type: 'SET_NAME'; name: string }
  | { type: 'SET_THEME'; theme: Theme }
  | { type: 'TOGGLE_DENSITY' }
  | { type: 'SAVE' }
  | { type: 'RETRY_LOAD' };

/** the settings page: loads the settings, then holds a draft the user edits and saves */
export const settingsMachine = setup({
  types: {
    context: {} as Ctx,
    events: {} as Ev,
  },
  actors: {
    loadSettings: fromPromise<Settings, void>(() => api.loadSettings()),
    saveSettings: fromPromise<Settings, Settings>(({ input }) => api.saveSettings(input)),
  },
}).createMachine({
  id: 'settings',
  initial: 'loading',
  context: { draft: blank, pending: blank },
  states: {
    loading: {
      invoke: {
        src: 'loadSettings',
        onDone: {
          target: 'ready',
          actions: assign({
            saved: ({ event }) => event.output,
            draft: ({ event }) => ({ ...event.output }),
          }),
        },
        onError: {
          target: 'failed',
          actions: assign({ loadError: ({ event }) => `Could not load settings: ${messageOf(event.error)}` }),
        },
      },
    },
    failed: {
      on: {
        RETRY_LOAD: { target: 'loading', actions: assign({ loadError: undefined }) },
      },
    },
    ready: {
      initial: 'idle',
      on: {
        SET_NAME: {
          actions: assign({ draft: ({ context, event }) => ({ ...context.draft, name: event.name }) }),
        },
        SET_THEME: {
          actions: assign({ draft: ({ context, event }) => ({ ...context.draft, theme: event.theme }) }),
        },
        TOGGLE_DENSITY: {
          actions: assign({
            draft: ({ context }) => ({
              ...context.draft,
              density: context.draft.density === 'compact' ? 'comfortable' : 'compact',
            }),
          }),
        },
        SAVE: {
          guard: ({ context }) => nameError(context.draft.name) === undefined,
          target: '.saving',
          reenter: true,
          actions: assign({
            pending: ({ context }) => ({ ...context.draft }),
            saveError: undefined,
          }),
        },
      },
      states: {
        idle: {},
        saving: {
          invoke: {
            src: 'saveSettings',
            input: ({ context }) => context.pending,
            onDone: {
              target: 'idle',
              actions: assign({ saved: ({ event }) => event.output }),
            },
            onError: {
              target: 'idle',
              actions: assign({ saveError: ({ event }) => `Save failed: ${messageOf(event.error)}` }),
            },
          },
        },
      },
    },
  },
});
