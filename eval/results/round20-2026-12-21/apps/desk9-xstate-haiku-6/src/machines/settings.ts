import { assign, fromPromise, setup } from "xstate";
import * as api from "../api.js";
import type { Density, Settings, Theme } from "../api.js";
import { errorMessage } from "./request";

export const NAME_MAX = 20;

export function nameError(name: string): string | null {
  if (name.length === 0) return "Display name is required";
  if (name.length > NAME_MAX) {
    return `Display name must be at most ${NAME_MAX} characters, not ${name.length}`;
  }
  return null;
}

export const settingsMachine = setup({
  types: {
    context: {} as {
      saved: Settings | null;
      draft: Settings | null;
      pending: Settings | null;
      loadError: string | null;
      saveError: string | null;
    },
    events: {} as
      | { type: "SET_NAME"; name: string }
      | { type: "SET_THEME"; theme: Theme }
      | { type: "TOGGLE_DENSITY" }
      | { type: "SAVE" }
      | { type: "RETRY_LOAD" },
  },
  actors: {
    loadSettings: fromPromise(() => api.loadSettings()),
    saveSettings: fromPromise(async ({ input }: { input: Settings | null }) => {
      if (input === null) throw new Error("nothing to save");
      return api.saveSettings(input);
    }),
  },
  guards: {
    valid: ({ context }) => context.draft !== null && nameError(context.draft.name) === null,
  },
}).createMachine({
  id: "settings",
  initial: "loading",
  context: { saved: null, draft: null, pending: null, loadError: null, saveError: null },
  states: {
    loading: {
      invoke: {
        src: "loadSettings",
        onDone: {
          target: "loaded",
          actions: assign({
            saved: ({ event }) => event.output,
            draft: ({ event }) => event.output,
          }),
        },
        onError: {
          target: "loadFailed",
          actions: assign({ loadError: ({ event }) => errorMessage(event.error) }),
        },
      },
    },
    loadFailed: {
      on: {
        RETRY_LOAD: {
          target: "loading",
          actions: assign({ loadError: () => null }),
        },
      },
    },
    loaded: {
      initial: "idle",
      on: {
        SET_NAME: {
          actions: assign({
            draft: ({ context, event }) => context.draft && { ...context.draft, name: event.name },
          }),
        },
        SET_THEME: {
          actions: assign({
            draft: ({ context, event }) => context.draft && { ...context.draft, theme: event.theme },
          }),
        },
        TOGGLE_DENSITY: {
          actions: assign({
            draft: ({ context }) =>
              context.draft && {
                ...context.draft,
                density: (context.draft.density === "compact" ? "comfortable" : "compact") as Density,
              },
          }),
        },
      },
      states: {
        idle: {
          on: {
            SAVE: {
              guard: "valid",
              target: "saving",
              actions: assign({
                pending: ({ context }) => context.draft,
                saveError: () => null,
              }),
            },
          },
        },
        saving: {
          on: {
            SAVE: {
              guard: "valid",
              target: "saving",
              reenter: true,
              actions: assign({
                pending: ({ context }) => context.draft,
                saveError: () => null,
              }),
            },
          },
          invoke: {
            src: "saveSettings",
            input: ({ context }) => context.pending,
            onDone: {
              target: "idle",
              actions: assign({
                saved: ({ event }) => event.output,
                pending: () => null,
              }),
            },
            onError: {
              target: "idle",
              actions: assign({
                pending: () => null,
                saveError: ({ event }) => errorMessage(event.error),
              }),
            },
          },
        },
      },
    },
  },
});
