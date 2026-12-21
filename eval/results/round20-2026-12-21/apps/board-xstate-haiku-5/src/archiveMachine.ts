import { assign, fromPromise, setup, stopChild } from 'xstate';
import { fetchArchived, restoreCard } from './api.js';
import { messageOf, runWrite, startWrite, withoutKey } from './writes';
import type { WriteEvent } from './writes';

export interface ArchivedCard {
  id: number;
  title: string;
}

type Op = { kind: 'restore'; card: ArchivedCard; index: number };

export interface ArchiveContext {
  rows: ArchivedCard[];
  error: string | null;
  restoreError: string | null;
  ops: Record<string, Op>;
  nextOp: number;
}

export type ArchiveEvent = { type: 'RESTORE'; id: number } | WriteEvent;

const archiveSetup = setup({
  types: {
    context: {} as ArchiveContext,
    events: {} as ArchiveEvent,
  },
  actors: {
    loadArchived: fromPromise<ArchivedCard[]>(() => fetchArchived()),
    runWrite,
  },
});

/** The archive page's list: loads on open, and restores rows at once. */
export const archiveMachine = archiveSetup.createMachine({
  id: 'archive',
  initial: 'loading',
  context: { rows: [], error: null, restoreError: null, ops: {}, nextOp: 1 },
  on: {
    OP_OK: {
      actions: [
        stopChild(({ event }) => event.opId),
        assign(({ context, event }) => ({ ops: withoutKey(context.ops, event.opId) })),
      ],
    },
    OP_FAIL: {
      actions: [
        stopChild(({ event }) => event.opId),
        assign(({ context, event }) => {
          const op = context.ops[event.opId];
          const ops = withoutKey(context.ops, event.opId);
          if (!op || context.rows.some(r => r.id === op.card.id)) return { ops };
          const rows = [...context.rows];
          rows.splice(Math.min(op.index, rows.length), 0, op.card);
          return { ops, rows, restoreError: `restore error: ${event.message}` };
        }),
      ],
    },
  },
  states: {
    loading: {
      invoke: {
        src: 'loadArchived',
        onDone: {
          target: 'ready',
          actions: assign({ rows: ({ event }) => event.output }),
        },
        onError: {
          target: 'failed',
          actions: assign({ error: ({ event }) => `archive error: ${messageOf(event.error)}` }),
        },
      },
    },
    ready: {
      on: {
        RESTORE: {
          guard: ({ context, event }) => context.rows.some(r => r.id === event.id),
          actions: assign(({ context, event, spawn }) => {
            const index = context.rows.findIndex(r => r.id === event.id);
            const card = context.rows[index];
            const id = event.id;
            return {
              rows: context.rows.filter(r => r.id !== id),
              restoreError: null,
              ...startWrite(context, spawn, () => restoreCard(id), { kind: 'restore', card, index }),
            };
          }),
        },
      },
    },
    failed: {},
  },
});
