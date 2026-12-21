import { assign, fromPromise, setup, spawnChild } from "xstate";
import { fetchArchived, type Archived } from "../api.js";
import type { Request } from "../server";
import { errorMessage } from "./common";
import { opMachine, type OpAccepted, type OpDeclined } from "./opMachine";

export type ArchivedView = { key: string; id: number; title: string };

type ArchiveContext = {
  cards: ArchivedView[];
  loadError: string | null;
  restoreError: string | null;
  ops: Record<string, { request: Request; undo: { card: ArchivedView; index: number } }>;
  seq: number;
};

type ArchiveEvent = { type: "restore"; id: number } | OpAccepted | OpDeclined;

const without = <T,>(record: Record<string, T>, key: string): Record<string, T> => {
  const next = { ...record };
  delete next[key];
  return next;
};

export const archiveMachine = setup({
  types: {
    context: {} as ArchiveContext,
    events: {} as ArchiveEvent,
  },
  actors: {
    op: opMachine,
    loadArchive: fromPromise<Archived[]>(() => fetchArchived()),
  },
}).createMachine({
  id: "archive",
  context: { cards: [], loadError: null, restoreError: null, ops: {}, seq: 0 },
  initial: "loading",
  on: {
    opAccepted: {
      // a restore the server accepted: the row stays off the list
      actions: assign(({ context, event }) => ({ ops: without(context.ops, event.opId) })),
    },
    opDeclined: {
      // a restore the server declined: the row goes back where it was
      actions: assign(({ context, event }) => {
        const op = context.ops[event.opId];
        if (!op) return {};
        const cards = [...context.cards];
        cards.splice(Math.min(op.undo.index, cards.length), 0, op.undo.card);
        return { ops: without(context.ops, event.opId), cards, restoreError: `restore error: ${event.message}` };
      }),
    },
  },
  states: {
    loading: {
      invoke: {
        src: "loadArchive",
        onDone: {
          target: "loaded",
          actions: assign({
            cards: ({ event }) => event.output.map((card) => ({ key: `a${card.id}`, id: card.id, title: card.title })),
          }),
        },
        onError: {
          target: "failed",
          actions: assign({ loadError: ({ event }) => errorMessage(event.error) }),
        },
      },
    },
    loaded: {
      on: {
        restore: {
          guard: ({ context, event }) => context.cards.some((card) => card.id === event.id),
          actions: [
            assign(({ context, event }) => {
              const index = context.cards.findIndex((card) => card.id === event.id);
              const card = context.cards[index];
              const seq = context.seq + 1;
              return {
                cards: context.cards.filter((candidate) => candidate.id !== event.id),
                restoreError: null,
                seq,
                ops: { ...context.ops, [`op${seq}`]: { request: { name: "restoreCard", id: card.id }, undo: { card, index } } },
              };
            }),
            spawnChild("op", {
              id: ({ context }) => `op${context.seq}`,
              input: ({ context }) => ({ opId: `op${context.seq}`, request: context.ops[`op${context.seq}`].request }),
            }),
          ],
        },
      },
    },
    failed: {},
  },
});
