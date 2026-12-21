import { assign, enqueueActions, fromCallback, fromPromise, setup } from "xstate";
import * as api from "../api.js";
import type { Density, Settings, Theme } from "../api.js";
import { errorMessage } from "./util";

export const MAX_NAME = 20;

export function nameError(name: string): string | null {
  if (name.length === 0) return "Display name is required";
  if (name.length > MAX_NAME) return `Display name must be at most ${MAX_NAME} characters, not ${name.length}`;
  return null;
}

type PendingSave = { seq: number; values: Settings };

export type SettingsContext = {
  loadError: string | null;
  /** The settings as the server last confirmed them. */
  saved: Settings | null;
  savedSeq: number;
  pending: PendingSave[];
  nextSeq: number;
  saveError: string | null;
  draft: Settings;
};

type SaveEvent =
  | { type: "save.done"; seq: number; result: Settings }
  | { type: "save.failed"; seq: number; message: string };

export type SettingsEvent =
  | { type: "load.retry" }
  | { type: "name.change"; value: string }
  | { type: "theme.set"; theme: Theme }
  | { type: "density.toggle" }
  | { type: "save" }
  | SaveEvent;

/** The saved line: the newest save still in the air, or else what the server confirmed. */
export function savedLine(ctx: SettingsContext): { values: Settings; saving: boolean } | null {
  const inFlight = ctx.pending.filter((p) => p.seq > ctx.savedSeq).at(-1);
  if (inFlight) return { values: inFlight.values, saving: true };
  return ctx.saved ? { values: ctx.saved, saving: false } : null;
}

const saver = fromCallback<{ type: "noop" }, { seq: number; values: Settings }>(({ input, sendBack }) => {
  let live = true;
  api.saveSettings(input.values).then(
    (result) => {
      if (live) sendBack({ type: "save.done", seq: input.seq, result } satisfies SaveEvent);
    },
    (error: unknown) => {
      if (live) sendBack({ type: "save.failed", seq: input.seq, message: errorMessage(error) } satisfies SaveEvent);
    },
  );
  return () => {
    live = false;
  };
});

const otherDensity = (d: Density): Density => (d === "compact" ? "comfortable" : "compact");

export const settingsMachine = setup({
  types: {
    context: {} as SettingsContext,
    events: {} as SettingsEvent,
  },
  actors: {
    loadSettings: fromPromise(() => api.loadSettings()),
    saver,
  },
}).createMachine({
  id: "settings",
  initial: "loading",
  context: {
    loadError: null,
    saved: null,
    savedSeq: 0,
    pending: [],
    nextSeq: 1,
    saveError: null,
    draft: { name: "", theme: "light", density: "comfortable" },
  },
  states: {
    loading: {
      entry: assign({ loadError: null }),
      invoke: {
        src: "loadSettings",
        onDone: {
          target: "ready",
          actions: assign({ saved: ({ event }) => event.output, draft: ({ event }) => ({ ...event.output }) }),
        },
        onError: {
          target: "failed",
          actions: assign({ loadError: ({ event }) => errorMessage(event.error) }),
        },
      },
    },
    failed: {
      on: { "load.retry": { target: "loading" } },
    },
    ready: {
      on: {
        "name.change": {
          actions: assign({ draft: ({ context, event }) => ({ ...context.draft, name: event.value }) }),
        },
        "theme.set": {
          actions: assign({ draft: ({ context, event }) => ({ ...context.draft, theme: event.theme }) }),
        },
        "density.toggle": {
          actions: assign({
            draft: ({ context }) => ({ ...context.draft, density: otherDensity(context.draft.density) }),
          }),
        },
        save: {
          guard: ({ context }) => nameError(context.draft.name) === null,
          actions: enqueueActions(({ context, enqueue }) => {
            const seq = context.nextSeq;
            const values = { ...context.draft };
            enqueue.assign({
              nextSeq: seq + 1,
              pending: [...context.pending, { seq, values }],
              saveError: null,
            });
            enqueue.spawnChild("saver", { id: `save-${seq}`, input: { seq, values } });
          }),
        },
        "save.done": {
          actions: enqueueActions(({ context, event, enqueue }) => {
            enqueue.stopChild(`save-${event.seq}`);
            const pending = context.pending.filter((p) => p.seq !== event.seq);
            if (event.seq > context.savedSeq) {
              enqueue.assign({ pending, saved: event.result, savedSeq: event.seq });
            } else {
              enqueue.assign({ pending });
            }
          }),
        },
        "save.failed": {
          actions: enqueueActions(({ context, event, enqueue }) => {
            enqueue.stopChild(`save-${event.seq}`);
            const pending = context.pending.filter((p) => p.seq !== event.seq);
            const latest = event.seq === context.nextSeq - 1;
            enqueue.assign({ pending, ...(latest ? { saveError: `Save failed: ${event.message}` } : {}) });
          }),
        },
      },
    },
  },
});
