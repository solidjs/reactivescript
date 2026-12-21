import { assign, enqueueActions, fromPromise, setup } from "xstate";
import * as api from "./api.js";
import type { Settings, Theme } from "./api.js";
import { errorMessage, fromRequest, requestActorId, type RequestSettled } from "./request";

export const NAME_MAX = 20;

export function nameError(name: string): string | null {
  if (name.trim() === "") return "Display name is required";
  if (name.length > NAME_MAX) return `Display name must be at most ${NAME_MAX} characters, not ${name.length}`;
  return null;
}

type Save = { requestId: number; settings: Settings };

interface SettingsContext {
  /** the settings as the server last confirmed them */
  saved: Settings | null;
  savedBy: number;
  draft: Settings;
  /** saves in flight, oldest first */
  saves: Save[];
  nextRequestId: number;
  loadError: string | null;
  saveError: string | null;
}

type SettingsEvent =
  | { type: "load.retry" }
  | { type: "name.change"; value: string }
  | { type: "theme.set"; theme: Theme }
  | { type: "density.toggle" }
  | { type: "save" }
  | RequestSettled<Settings>;

/** The saved line: the newest save in flight, or else what the server confirmed. */
export function shownSaved(c: SettingsContext): { settings: Settings; saving: boolean } | null {
  const pending = c.saves.at(-1);
  if (pending) return { settings: pending.settings, saving: true };
  return c.saved ? { settings: c.saved, saving: false } : null;
}

export const settingsMachine = setup({
  types: {
    context: {} as SettingsContext,
    events: {} as SettingsEvent,
  },
  actors: {
    loadSettings: fromPromise<Settings>(() => api.loadSettings()),
    saveSettings: fromRequest<Save, Settings>(({ settings }) => api.saveSettings(settings)),
  },
}).createMachine({
  id: "settings",
  initial: "loading",
  context: {
    saved: null,
    savedBy: 0,
    draft: { name: "", theme: "light", density: "comfortable" },
    saves: [],
    nextRequestId: 1,
    loadError: null,
    saveError: null,
  },
  states: {
    loading: {
      invoke: {
        src: "loadSettings",
        onDone: {
          target: "ready",
          actions: assign({ saved: ({ event }) => event.output, draft: ({ event }) => event.output, loadError: null }),
        },
        onError: { target: "failed", actions: assign({ loadError: ({ event }) => errorMessage(event.error) }) },
      },
    },
    failed: {
      on: { "load.retry": "loading" },
    },
    ready: {
      on: {
        "name.change": { actions: assign({ draft: ({ context, event }) => ({ ...context.draft, name: event.value }) }) },
        "theme.set": { actions: assign({ draft: ({ context, event }) => ({ ...context.draft, theme: event.theme }) }) },
        "density.toggle": {
          actions: assign({
            draft: ({ context }) => ({
              ...context.draft,
              density: context.draft.density === "compact" ? "comfortable" : "compact",
            }),
          }),
        },
        save: {
          guard: ({ context }) => nameError(context.draft.name) === null,
          actions: enqueueActions(({ context, enqueue }) => {
            const save: Save = { requestId: context.nextRequestId, settings: { ...context.draft } };
            enqueue.assign({ saves: [...context.saves, save], nextRequestId: save.requestId + 1, saveError: null });
            enqueue.spawnChild("saveSettings", { id: requestActorId(save.requestId), input: save });
          }),
        },
        "request.ok": {
          actions: enqueueActions(({ context, event, enqueue }) => {
            enqueue.stopChild(requestActorId(event.requestId));
            const newer = event.requestId > context.savedBy;
            enqueue.assign({
              saves: context.saves.filter(s => s.requestId !== event.requestId),
              saved: newer ? event.result : context.saved,
              savedBy: newer ? event.requestId : context.savedBy,
            });
          }),
        },
        "request.fail": {
          actions: enqueueActions(({ context, event, enqueue }) => {
            enqueue.stopChild(requestActorId(event.requestId));
            // only the latest save speaks for the form; an older one's failure is overtaken by it
            const latest = event.requestId === context.nextRequestId - 1;
            enqueue.assign({
              saves: context.saves.filter(s => s.requestId !== event.requestId),
              saveError: latest ? event.message : context.saveError,
            });
          }),
        },
      },
    },
  },
});
