import { assign, setup } from "xstate";
import { fetchArchived, restoreCard } from "../api";
import type { Archived } from "../api";
import { requestMachine, type SettledEvent } from "../requests";

export type ArchiveContext = {
  status: "loading" | "loaded" | "failed";
  error: string | null;
  items: Archived[];
  /** restores in the air: their rows are hidden until the server answers */
  restoring: { id: number; cardId: number }[];
  restoreError: string | null;
  loadId: number;
  nextId: number;
};

export type ArchiveEvent = { type: "restore"; cardId: number } | SettledEvent;

/** The archive page's state machine: loads the archived cards once, and restores them one at a time. */
export const archiveMachine = setup({
  actors: { request: requestMachine },
  types: {
    context: {} as ArchiveContext,
    events: {} as ArchiveEvent,
  },
}).createMachine({
  id: "archive",
  context: { status: "loading", error: null, items: [], restoring: [], restoreError: null, loadId: 1, nextId: 2 },
  entry: assign(({ context, spawn }): Partial<ArchiveContext> => {
    spawn("request", { input: { requestId: context.loadId, run: () => fetchArchived() } });
    return {};
  }),
  on: {
    restore: {
      guard: ({ context, event }) =>
        context.status === "loaded" &&
        context.items.some(i => i.id === event.cardId) &&
        !context.restoring.some(r => r.cardId === event.cardId),
      actions: assign(({ context, event, spawn }): ArchiveContext => {
        const cardId = event.cardId;
        const id = context.nextId;
        spawn("request", { input: { requestId: id, run: () => restoreCard(cardId) } });
        return {
          ...context,
          nextId: id + 1,
          restoreError: null,
          restoring: [...context.restoring, { id, cardId }],
        };
      }),
    },

    settled: {
      actions: assign(({ context, event }): ArchiveContext => {
        const { requestId, result } = event;
        if (requestId === context.loadId) {
          return result.ok
            ? { ...context, status: "loaded", error: null, items: result.output as Archived[] }
            : { ...context, status: "failed", error: result.message };
        }
        const r = context.restoring.find(x => x.id === requestId);
        if (!r) return context;
        const restoring = context.restoring.filter(x => x.id !== requestId);
        if (result.ok) return { ...context, restoring, items: context.items.filter(i => i.id !== r.cardId) };
        return { ...context, restoring, restoreError: `restore error: ${result.message}` };
      }),
    },
  },
});
