import { assign, fromPromise, setup } from 'xstate';
import * as api from './api.js';
import type { Settings, Theme } from './api.js';
import { errorMessage } from './errors';

export const NAME_MAX = 20;

export function nameError(name: string): string | undefined {
  if (name.trim() === '') return 'Display name is required';
  if (name.length > NAME_MAX) return `Display name must be at most ${NAME_MAX} characters, not ${name.length}`;
  return undefined;
}

export type SettingsContext = {
  saved: Settings | undefined;
  draft: Settings | undefined;
  pending: Settings | undefined;
  loadError: string | undefined;
  saveError: string | undefined;
};

export type SettingsEvent =
  | { type: 'RETRY_LOAD' }
  | { type: 'NAME'; value: string }
  | { type: 'THEME'; theme: Theme }
  | { type: 'DENSITY_TOGGLE' }
  | { type: 'SAVE' };

export const settingsMachine = setup({
  types: {
    context: {} as SettingsContext,
    events: {} as SettingsEvent,
  },
  actors: {
    loadSettings: fromPromise<Settings, undefined>(() => api.loadSettings()),
    saveSettings: fromPromise<Settings, Settings>(({ input }) => api.saveSettings(input)),
  },
  guards: {
    draftValid: ({ context }) => context.draft !== undefined && nameError(context.draft.name) === undefined,
  },
}).createMachine({
  id: 'settings',
  context: { saved: undefined, draft: undefined, pending: undefined, loadError: undefined, saveError: undefined },
  initial: 'loading',
  states: {
    loading: {
      invoke: {
        src: 'loadSettings',
        onDone: {
          target: 'editing',
          actions: assign({
            saved: ({ event }) => event.output,
            draft: ({ event }) => event.output,
            loadError: () => undefined,
          }),
        },
        onError: {
          target: 'loadFailed',
          actions: assign({ loadError: ({ event }) => errorMessage(event.error) }),
        },
      },
    },
    loadFailed: {
      on: { RETRY_LOAD: 'loading' },
    },
    editing: {
      initial: 'idle',
      on: {
        NAME: {
          actions: assign({
            draft: ({ context, event }) => context.draft && { ...context.draft, name: event.value },
          }),
        },
        THEME: {
          actions: assign({
            draft: ({ context, event }) => context.draft && { ...context.draft, theme: event.theme },
          }),
        },
        DENSITY_TOGGLE: {
          actions: assign({
            draft: ({ context }) =>
              context.draft && {
                ...context.draft,
                density: context.draft.density === 'compact' ? 'comfortable' : 'compact',
              },
          }),
        },
        SAVE: {
          guard: 'draftValid',
          target: '.submitting',
          actions: assign({
            pending: ({ context }) => context.draft,
            saveError: () => undefined,
          }),
        },
      },
      states: {
        idle: {},
        submitting: {
          always: { target: 'saving' },
        },
        saving: {
          invoke: {
            src: 'saveSettings',
            input: ({ context }) => context.pending as Settings,
            onDone: {
              target: 'idle',
              actions: assign({
                saved: ({ event }) => event.output,
                pending: () => undefined,
              }),
            },
            onError: {
              target: 'idle',
              actions: assign({
                pending: () => undefined,
                saveError: ({ event }) => errorMessage(event.error),
              }),
            },
          },
        },
      },
    },
  },
});
