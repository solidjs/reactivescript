import { assign, fromPromise, setup } from "xstate";
import * as api from "../api.js";
import type { Density, Settings, Theme } from "../api.js";
import { messageOf } from "../errors.js";

export const NAME_LIMIT = 20;

export type SettingsCtx = {
  /** The last saved settings the server answered with; null until loaded. */
  saved: Settings | null;
  /** The form's values. Only the user changes it; saving never does. */
  draft: Settings | null;
  /** The values of the save in flight. */
  pending: Settings;
  loadError: string | null;
  saveError: string | null;
};

export type SettingsEvent =
  | { type: "RETRY_LOAD" }
  | { type: "SET_NAME"; value: string }
  | { type: "SET_THEME"; theme: Theme }
  | { type: "TOGGLE_DENSITY" }
  | { type: "SAVE" };

export const nameIsValid = (name: string): boolean =>
  name.trim() !== "" && name.length <= NAME_LIMIT;

const EMPTY: Settings = { name: "", theme: "light", density: "comfortable" };

const nextDensity = (d: Density): Density => (d === "comfortable" ? "compact" : "comfortable");

export const settingsMachine = setup({
  types: {
    context: {} as SettingsCtx,
    events: {} as SettingsEvent,
  },
  actors: {
    loadSettings: fromPromise<Settings, unknown>(() => api.loadSettings()),
    saveSettings: fromPromise<Settings, Settings>(({ input }) => api.saveSettings(input)),
  },
  guards: {
    draftIsValid: ({ context }) => context.draft !== null && nameIsValid(context.draft.name),
  },
}).createMachine({
  id: "settings",
  context: {
    saved: null,
    draft: null,
    pending: EMPTY,
    loadError: null,
    saveError: null,
  },
  initial: "loading",
  states: {
    loading: {
      invoke: {
        src: "loadSettings",
        onDone: {
          target: "editing",
          actions: assign({
            saved: ({ event }) => event.output,
            draft: ({ event }) => event.output,
            loadError: null,
          }),
        },
        onError: {
          target: "loadFailed",
          actions: assign({ loadError: ({ event }) => messageOf(event.error) }),
        },
      },
    },

    loadFailed: {
      on: {
        RETRY_LOAD: { target: "loading" },
      },
    },

    editing: {
      initial: "idle",
      on: {
        SET_NAME: {
          actions: assign({
            draft: ({ context, event }) => (context.draft ? { ...context.draft, name: event.value } : null),
          }),
        },
        SET_THEME: {
          actions: assign({
            draft: ({ context, event }) => (context.draft ? { ...context.draft, theme: event.theme } : null),
          }),
        },
        TOGGLE_DENSITY: {
          actions: assign({
            draft: ({ context }) =>
              context.draft ? { ...context.draft, density: nextDensity(context.draft.density) } : null,
          }),
        },
      },
      states: {
        idle: {
          on: {
            SAVE: {
              guard: "draftIsValid",
              target: "saving",
              actions: assign({
                pending: ({ context }) => context.draft ?? EMPTY,
                saveError: null,
              }),
            },
          },
        },
        saving: {
          invoke: {
            src: "saveSettings",
            input: ({ context }) => context.pending,
            onDone: {
              target: "idle",
              actions: assign({ saved: ({ event }) => event.output }),
            },
            onError: {
              target: "idle",
              actions: assign({ saveError: ({ event }) => messageOf(event.error) }),
            },
          },
        },
      },
    },
  },
});
