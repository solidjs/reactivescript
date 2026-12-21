import { assign, setup } from "xstate";
import type { Settings, Theme } from "./api.js";
import { errorMessage, loadSettingsLogic, mutationMachine, type MutationEvent } from "./requests";

export const NAME_MAX = 20;

export function nameError(name: string): string | null {
  if (name.trim() === "") return "Display name is required";
  if (name.length > NAME_MAX) return `Display name must be at most ${NAME_MAX} characters, not ${name.length}`;
  return null;
}

type PendingSave = { opId: number; settings: Settings };

export type SettingsContext = {
  loadError: string;
  /** what the server last said it saved, and the save that answer belongs to (0: the load) */
  saved: Settings | null;
  savedBy: number;
  pending: PendingSave[];
  saveError: string | null;
  draft: Settings;
  nextOpId: number;
};

export type SettingsEvent =
  | { type: "load.retry" }
  | { type: "draft.name"; value: string }
  | { type: "draft.theme"; theme: Theme }
  | { type: "draft.toggleDensity" }
  | { type: "save" }
  | MutationEvent;

/** The settings the saved line shows: the newest save still in the air, else the last one saved. */
export function shownSettings(ctx: SettingsContext): { settings: Settings | null; saving: boolean } {
  const newest = ctx.pending.filter(p => p.opId > ctx.savedBy).at(-1);
  if (newest) return { settings: newest.settings, saving: true };
  return { settings: ctx.saved, saving: false };
}

export const settingsMachine = setup({
  types: {
    context: {} as SettingsContext,
    events: {} as SettingsEvent,
  },
  actors: { loadSettings: loadSettingsLogic, mutation: mutationMachine },
}).createMachine({
  id: "settings",
  context: {
    loadError: "",
    saved: null,
    savedBy: 0,
    pending: [],
    saveError: null,
    draft: { name: "", theme: "light", density: "comfortable" },
    nextOpId: 1,
  },
  initial: "loading",
  states: {
    loading: {
      invoke: {
        src: "loadSettings",
        onDone: {
          target: "ready",
          actions: assign({ saved: ({ event }) => event.output, draft: ({ event }) => ({ ...event.output }) }),
        },
        onError: { target: "failed", actions: assign({ loadError: ({ event }) => errorMessage(event.error) }) },
      },
    },
    failed: {
      on: { "load.retry": "loading" },
    },
    ready: {
      on: {
        "draft.name": { actions: assign({ draft: ({ context, event }) => ({ ...context.draft, name: event.value }) }) },
        "draft.theme": { actions: assign({ draft: ({ context, event }) => ({ ...context.draft, theme: event.theme }) }) },
        "draft.toggleDensity": {
          actions: assign({
            draft: ({ context }) => ({
              ...context.draft,
              density: context.draft.density === "compact" ? "comfortable" : "compact",
            }),
          }),
        },
        save: {
          guard: ({ context }) => nameError(context.draft.name) === null,
          actions: assign(({ context, spawn }) => {
            const opId = context.nextOpId;
            const settings = { ...context.draft };
            spawn("mutation", { id: `save-${opId}`, input: { opId, mutation: { kind: "saveSettings", settings } } });
            return { nextOpId: opId + 1, saveError: null, pending: [...context.pending, { opId, settings }] };
          }),
        },
        "mutation.done": {
          actions: assign(({ context, event }) => {
            const pending = context.pending.filter(p => p.opId !== event.opId);
            // answers can arrive out of order: an older save's answer never replaces a newer one's
            if (event.result.kind === "saveSettings" && event.opId > context.savedBy) {
              return { pending, saved: event.result.value, savedBy: event.opId };
            }
            return { pending };
          }),
        },
        "mutation.failed": {
          actions: assign(({ context, event }) => ({
            pending: context.pending.filter(p => p.opId !== event.opId),
            saveError: `Save failed: ${event.message}`,
          })),
        },
      },
    },
  },
});
