import { assign, enqueueActions, fromPromise, setup } from "xstate";
import * as api from "../api.js";
import type { Settings } from "../api.js";
import { createMutationMachine, errorMessage, type MutationEvent } from "./mutation";

export const MAX_NAME = 20;

export function nameError(name: string): string | null {
  if (name.length === 0) return "Display name is required";
  if (name.length > MAX_NAME) return `Display name must be at most ${MAX_NAME} characters, not ${name.length}`;
  return null;
}

type SaveRequest = { seq: number; settings: Settings };

export type SettingsContext = {
  /** what the server last confirmed */
  saved: Settings | null;
  savedSeq: number;
  draft: Settings;
  loadError: string | null;
  /** saves in flight, oldest first */
  saving: SaveRequest[];
  seq: number;
  saveError: string | null;
};

export type SettingsEvent =
  | { type: "load.retry" }
  | { type: "name.change"; value: string }
  | { type: "theme.set"; theme: Settings["theme"] }
  | { type: "density.toggle" }
  | { type: "save" }
  | MutationEvent<SaveRequest, Settings>;

export const settingsMachine = setup({
  types: {
    context: {} as SettingsContext,
    events: {} as SettingsEvent,
  },
  actors: {
    loadSettings: fromPromise<Settings>(() => api.loadSettings()),
    save: createMutationMachine<SaveRequest, Settings>(req => api.saveSettings(req.settings)),
  },
}).createMachine({
  id: "settings",
  initial: "loading",
  context: {
    saved: null,
    savedSeq: -1,
    draft: { name: "", theme: "light", density: "comfortable" },
    loadError: null,
    saving: [],
    seq: 0,
    saveError: null,
  },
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
            const request: SaveRequest = { seq: context.seq, settings: { ...context.draft } };
            enqueue.assign({ seq: context.seq + 1, saving: [...context.saving, request], saveError: null });
            enqueue.spawnChild("save", { input: request });
          }),
        },
        "mutation.done": {
          actions: assign(({ context, event }) => {
            const req = event.request;
            const newer = req.seq > context.savedSeq;
            return {
              saving: context.saving.filter(s => s.seq !== req.seq),
              saved: newer ? event.output : context.saved,
              savedSeq: newer ? req.seq : context.savedSeq,
            };
          }),
        },
        "mutation.failed": {
          actions: assign(({ context, event }) => ({
            saving: context.saving.filter(s => s.seq !== event.request.seq),
            saveError: `Save failed: ${event.message}`,
          })),
        },
      },
    },
  },
});

/** The saved line: the newest save in flight, or what the server last confirmed. */
export function savedLine(ctx: SettingsContext): string | null {
  const inFlight = ctx.saving.at(-1);
  const shown = inFlight?.settings ?? ctx.saved;
  if (!shown) return null;
  const line = `Saved: ${shown.name} · ${shown.theme} · ${shown.density}`;
  return inFlight ? `${line} (saving…)` : line;
}
