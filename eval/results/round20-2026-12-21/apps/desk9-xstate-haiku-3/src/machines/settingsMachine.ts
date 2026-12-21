import { assign, fromPromise, setup } from "xstate";
import * as api from "../api.js";
import type { Settings, Theme } from "../api.js";
import { messageOf } from "./util.js";

export const NAME_MAX = 20;

/** why the display name cannot be saved, or null when it can */
export function nameProblem(name: string): string | null {
  if (name.length === 0) return "Display name is required";
  if (name.length > NAME_MAX) {
    return `Display name must be at most ${NAME_MAX} characters, not ${name.length}`;
  }
  return null;
}

export interface SettingsContext {
  saved: Settings | null;
  draft: Settings | null;
  pending: Settings | null;
  loadError: string | null;
  saveError: string | null;
}

export type SettingsEvent =
  | { type: "name.set"; value: string }
  | { type: "theme.set"; theme: Theme }
  | { type: "density.toggle" }
  | { type: "save" }
  | { type: "load.retry" };

const loadLogic = fromPromise(() => api.loadSettings());
const saveLogic = fromPromise<Settings, Settings>(({ input }) => api.saveSettings(input));

export const settingsMachine = setup({
  types: {
    context: {} as SettingsContext,
    events: {} as SettingsEvent,
  },
  actors: { loadLogic, saveLogic },
}).createMachine({
  id: "settings",
  context: { saved: null, draft: null, pending: null, loadError: null, saveError: null },
  initial: "loading",
  states: {
    loading: {
      invoke: {
        src: "loadLogic",
        onDone: {
          target: "loaded",
          actions: assign({
            saved: ({ event }) => event.output,
            draft: ({ event }) => event.output,
            loadError: () => null,
          }),
        },
        onError: {
          target: "failed",
          actions: assign({ loadError: ({ event }) => messageOf(event.error) }),
        },
      },
    },
    failed: {
      on: { "load.retry": { target: "loading" } },
    },
    loaded: {
      initial: "idle",
      on: {
        "name.set": {
          actions: assign({
            draft: ({ context, event }) => (context.draft ? { ...context.draft, name: event.value } : null),
          }),
        },
        "theme.set": {
          actions: assign({
            draft: ({ context, event }) => (context.draft ? { ...context.draft, theme: event.theme } : null),
          }),
        },
        "density.toggle": {
          actions: assign({
            draft: ({ context }) =>
              context.draft
                ? {
                    ...context.draft,
                    density: context.draft.density === "compact" ? "comfortable" : "compact",
                  }
                : null,
          }),
        },
        save: {
          guard: ({ context }) => context.draft !== null && nameProblem(context.draft.name) === null,
          target: ".saving",
          reenter: true,
          actions: assign({
            pending: ({ context }) => context.draft,
            saveError: () => null,
          }),
        },
      },
      states: {
        idle: {},
        saving: {
          invoke: {
            src: "saveLogic",
            input: ({ context }) => context.pending as Settings,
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
                saveError: ({ event }) => messageOf(event.error),
                pending: () => null,
              }),
            },
          },
        },
      },
    },
  },
});
