import { assign, fromPromise, setup, spawnChild } from "xstate";
import * as api from "../api.js";
import type { Settings } from "../api.js";
import { errorMessage, requestMachine, type Fail, type Ok } from "./request";

export const NAME_MAX = 20;

/** The display name's error, or null when it is valid. */
export function nameError(name: string): string | null {
  if (name.trim() === "") return "Display name is required";
  if (name.length > NAME_MAX) return `Display name must be at most ${NAME_MAX} characters, not ${name.length}`;
  return null;
}

export type PendingSave = { opId: number; settings: Settings };

export type SettingsContext = {
  loadError: string | null;
  /** the settings as last loaded or saved */
  saved: Settings | null;
  /** the opId of the save `saved` came from (0: loaded) */
  savedOp: number;
  draft: Settings | null;
  /** saves in flight, oldest first */
  saves: PendingSave[];
  seq: number;
  saveError: string | null;
};

export type SettingsEvent =
  | { type: "load.retry" }
  | { type: "name.change"; value: string }
  | { type: "theme.set"; theme: Settings["theme"] }
  | { type: "density.toggle" }
  | { type: "save" }
  | Ok<"saveSettings", Settings, Settings>
  | Fail<"saveSettings", Settings>;

export const settingsMachine = setup({
  types: {
    context: {} as SettingsContext,
    events: {} as SettingsEvent,
  },
  actors: {
    loadSettings: fromPromise<Settings>(() => api.loadSettings()),
    saveSettings: requestMachine("saveSettings", (s: Settings) => api.saveSettings(s)),
  },
  guards: {
    draftIsValid: ({ context }) => context.draft !== null && nameError(context.draft.name) === null,
  },
}).createMachine({
  id: "settings",
  context: {
    loadError: null,
    saved: null,
    savedOp: 0,
    draft: null,
    saves: [],
    seq: 0,
    saveError: null,
  },
  initial: "loading",
  states: {
    loading: {
      entry: assign({ loadError: null }),
      invoke: {
        src: "loadSettings",
        onDone: {
          target: "ready",
          actions: assign({ saved: ({ event }) => event.output, draft: ({ event }) => event.output }),
        },
        onError: {
          target: "loadFailed",
          actions: assign({ loadError: ({ event }) => errorMessage(event.error) }),
        },
      },
    },
    loadFailed: {
      on: { "load.retry": { target: "loading" } },
    },
    ready: {
      on: {
        "name.change": {
          actions: assign({ draft: ({ context, event }) => context.draft && { ...context.draft, name: event.value } }),
        },
        "theme.set": {
          actions: assign({ draft: ({ context, event }) => context.draft && { ...context.draft, theme: event.theme } }),
        },
        "density.toggle": {
          actions: assign({
            draft: ({ context }) =>
              context.draft && {
                ...context.draft,
                density: context.draft.density === "compact" ? ("comfortable" as const) : ("compact" as const),
              },
          }),
        },
        save: {
          guard: "draftIsValid",
          actions: [
            assign(({ context }) => ({
              seq: context.seq + 1,
              saves: [...context.saves, { opId: context.seq + 1, settings: context.draft as Settings }],
              saveError: null,
            })),
            spawnChild("saveSettings", {
              input: ({ context }) => ({ opId: context.seq, args: context.draft as Settings }),
            }),
          ],
        },
        "saveSettings.ok": {
          actions: assign(({ context, event }) => ({
            saves: context.saves.filter(s => s.opId !== event.opId),
            // an older save landing late does not undo a newer one that already landed
            ...(event.opId > context.savedOp ? { saved: event.output, savedOp: event.opId } : {}),
          })),
        },
        "saveSettings.fail": {
          actions: assign(({ context, event }) => ({
            saves: context.saves.filter(s => s.opId !== event.opId),
            // only the latest save speaks for the form; an older one failing under it is superseded
            ...(event.opId === context.seq ? { saveError: event.message } : {}),
          })),
        },
      },
    },
  },
});
