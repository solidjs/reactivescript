import { assign, enqueueActions, fromPromise, setup } from "xstate";
import { loadSettings, saveSettings } from "../api.js";
import type { Density, Settings, Theme } from "../api.js";
import { errorMessage, mutationId, mutationLogic, type MutationResultEvent } from "./mutation";

export const NAME_MAX = 20;

export function nameError(name: string): string | null {
  if (name.trim() === "") return "Display name is required";
  if (name.length > NAME_MAX) return `Display name must be at most ${NAME_MAX} characters, not ${name.length}`;
  return null;
}

type PendingSave = { seq: number; settings: Settings };

type Context = {
  loadError: string | null;
  saved: Settings | null;
  savedSeq: number;
  draft: Settings;
  saves: PendingSave[];
  saveError: string | null;
  seq: number;
};

type Event =
  | { type: "retry" }
  | { type: "name.change"; value: string }
  | { type: "theme.set"; value: Theme }
  | { type: "density.toggle" }
  | { type: "save" }
  | MutationResultEvent;

export const settingsMachine = setup({
  types: { context: {} as Context, events: {} as Event },
  actors: {
    loadSettings: fromPromise(() => loadSettings()),
    mutation: mutationLogic,
  },
  guards: {
    draftValid: ({ context }) => nameError(context.draft.name) === null,
  },
}).createMachine({
  id: "settings",
  context: {
    loadError: null,
    saved: null,
    savedSeq: -1,
    draft: { name: "", theme: "light", density: "comfortable" },
    saves: [],
    saveError: null,
    seq: 0,
  },
  initial: "loading",
  states: {
    loading: {
      entry: assign({ loadError: null }),
      invoke: {
        src: "loadSettings",
        onDone: {
          target: "ready",
          actions: assign(({ event }) => ({ saved: event.output, draft: { ...event.output } })),
        },
        onError: {
          target: "failed",
          actions: assign(({ event }) => ({ loadError: errorMessage(event.error) })),
        },
      },
    },
    failed: {
      on: { retry: "loading" },
    },
    ready: {
      on: {
        "name.change": { actions: assign(({ context, event }) => ({ draft: { ...context.draft, name: event.value } })) },
        "theme.set": { actions: assign(({ context, event }) => ({ draft: { ...context.draft, theme: event.value } })) },
        "density.toggle": {
          actions: assign(({ context }) => ({
            draft: {
              ...context.draft,
              density: (context.draft.density === "compact" ? "comfortable" : "compact") satisfies Density,
            },
          })),
        },
        save: {
          guard: "draftValid",
          actions: enqueueActions(({ context, enqueue }) => {
            const seq = context.seq;
            const settings: Settings = { ...context.draft };
            enqueue.assign({
              seq: seq + 1,
              saves: [...context.saves, { seq, settings }],
              saveError: null,
            });
            enqueue.spawnChild("mutation", { id: mutationId(seq), input: { seq, run: () => saveSettings(settings) } });
          }),
        },
        "mutation.done": {
          actions: enqueueActions(({ context, event, enqueue }) => {
            const output = event.output as Settings;
            const newer = event.seq > context.savedSeq;
            enqueue.assign({
              saves: context.saves.filter(s => s.seq !== event.seq),
              saved: newer ? output : context.saved,
              savedSeq: newer ? event.seq : context.savedSeq,
            });
            enqueue.stopChild(mutationId(event.seq));
          }),
        },
        "mutation.failed": {
          actions: enqueueActions(({ context, event, enqueue }) => {
            enqueue.assign({
              saves: context.saves.filter(s => s.seq !== event.seq),
              saveError: event.message,
            });
            enqueue.stopChild(mutationId(event.seq));
          }),
        },
      },
    },
  },
});
