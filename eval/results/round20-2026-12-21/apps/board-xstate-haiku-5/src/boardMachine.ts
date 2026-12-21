import { assign, fromPromise, raise, setup, stopChild } from 'xstate';
import {
  addCard,
  addItem,
  archiveCard,
  fetchCards,
  fetchChecklist,
  moveCard,
  renameCard,
  toggleItem,
} from './api.js';
import type { Card as ApiCard, Column, Item as ApiItem } from './api.js';
import { messageOf, runWrite, startWrite, withoutKey } from './writes';
import type { Spawn, WriteEvent } from './writes';

export const COLUMNS: readonly Column[] = ['todo', 'doing', 'done'];
export const COLUMN_NAME: Record<Column, string> = { todo: 'To do', doing: 'Doing', done: 'Done' };
export const WIP_LIMIT = 3;

export type Dir = 'left' | 'right' | 'up' | 'down';

/** A card as the board shows it. `id` is null while the server has not answered an add. */
export interface BoardCard {
  key: string;
  id: number | null;
  title: string;
  done: number;
  total: number;
}

export interface ChecklistItem {
  key: string;
  id: number | null;
  text: string;
  done: boolean;
}

export type Cols = Record<Column, BoardCard[]>;

/** A server request the board has started and not yet heard back about; it knows how to undo itself. */
type Op =
  | { kind: 'move'; cardId: number; from: { column: Column; index: number } }
  | { kind: 'add'; key: string }
  | { kind: 'rename'; cardId: number; prev: string }
  | { kind: 'archive'; card: BoardCard; column: Column; index: number }
  | { kind: 'toggle'; cardId: number; key: string; prev: boolean }
  | { kind: 'addItem'; cardId: number; key: string };

export interface BoardContext {
  cols: Cols;
  colError: Record<Column, string | null>;
  ops: Record<string, Op>;
  nextOp: number;
  /** bumped whenever a request starts; a column refresh only lands if nothing started since it did */
  writeSeq: number;
  refreshSeq: number;
  selectedId: number | null;
  checklist: { status: 'loading' | 'ready' | 'error'; items: ChecklistItem[]; error: string | null };
  moveError: string | null;
  addError: string | null;
  renameError: string | null;
  archiveError: string | null;
  itemError: string | null;
}

export type BoardEvent =
  | { type: 'SELECT'; key: string }
  | { type: 'MOVE'; key: string; dir: Dir }
  | { type: 'RETRY'; column: Column }
  | { type: 'ADD_CARD'; title: string }
  | { type: 'RENAME'; title: string }
  | { type: 'ARCHIVE' }
  | { type: 'TOGGLE_ITEM'; key: string }
  | { type: 'ADD_ITEM'; text: string }
  | { type: 'REFRESH_COLUMNS' }
  | { type: 'REFRESH_BOARD' }
  | WriteEvent;

const toCard = (c: ApiCard): BoardCard => ({ key: `c${c.id}`, id: c.id, title: c.title, done: c.done, total: c.total });
const toItem = (i: ApiItem): ChecklistItem => ({ key: `i${i.id}`, id: i.id, text: i.text, done: i.done });

function locate(cols: Cols, key: string): { column: Column; index: number; card: BoardCard } | null {
  for (const column of COLUMNS) {
    const index = cols[column].findIndex(c => c.key === key);
    if (index >= 0) return { column, index, card: cols[column][index] };
  }
  return null;
}

function removeKey(cols: Cols, key: string): Cols {
  return {
    todo: cols.todo.filter(c => c.key !== key),
    doing: cols.doing.filter(c => c.key !== key),
    done: cols.done.filter(c => c.key !== key),
  };
}

function insertAt(cols: Cols, column: Column, index: number, card: BoardCard): Cols {
  const list = [...cols[column]];
  list.splice(Math.min(Math.max(index, 0), list.length), 0, card);
  return { ...cols, [column]: list };
}

function updateCard(cols: Cols, match: (c: BoardCard) => boolean, change: (c: BoardCard) => BoardCard): Cols {
  const map = (list: BoardCard[]) => list.map(c => (match(c) ? change(c) : c));
  return { todo: map(cols.todo), doing: map(cols.doing), done: map(cols.done) };
}

interface MovePlan {
  card: BoardCard;
  cardId: number;
  key: string;
  from: { column: Column; index: number };
  to: { column: Column; index: number };
}

function planMove(cols: Cols, key: string, dir: Dir): MovePlan | null {
  const at = locate(cols, key);
  if (!at || at.card.id === null) return null;
  const from = { column: at.column, index: at.index };
  const cardId = at.card.id;
  if (dir === 'up' || dir === 'down') {
    const index = dir === 'up' ? at.index - 1 : at.index + 1;
    if (index < 0 || index >= cols[at.column].length) return null;
    return { card: at.card, cardId, key, from, to: { column: at.column, index } };
  }
  const next = COLUMNS.indexOf(at.column) + (dir === 'left' ? -1 : 1);
  if (next < 0 || next >= COLUMNS.length) return null;
  const target = COLUMNS[next];
  return { card: at.card, cardId, key, from, to: { column: target, index: cols[target].length } };
}

/** Moves into Doing are refused while it is at its limit. */
function isWithinLimit(cols: Cols, plan: MovePlan): boolean {
  return !(plan.to.column === 'doing' && plan.from.column !== 'doing' && cols.doing.length >= WIP_LIMIT);
}

/** What a move button for a card shows: not shown, shown and enabled, or shown and disabled. */
export function moveButton(cols: Cols, key: string, dir: Dir): 'hidden' | 'enabled' | 'disabled' {
  const plan = planMove(cols, key, dir);
  if (plan === null) return 'hidden';
  return isWithinLimit(cols, plan) ? 'enabled' : 'disabled';
}

export function selectedCardOf(ctx: BoardContext): BoardCard | null {
  if (ctx.selectedId === null) return null;
  const id = ctx.selectedId;
  for (const column of COLUMNS) {
    const card = ctx.cols[column].find(c => c.id === id);
    if (card) return card;
  }
  return null;
}

function canSelect(ctx: BoardContext, key: string): boolean {
  const at = locate(ctx.cols, key);
  return at !== null && at.card.id !== null;
}

/** Undo or settle a request that the server accepted. */
function applyOk(ctx: BoardContext, op: Op, output: unknown): Partial<BoardContext> {
  if (op.kind === 'add') {
    const id = (output as { id: number }).id;
    return { cols: updateCard(ctx.cols, c => c.key === op.key, c => ({ ...c, key: `c${id}`, id })) };
  }
  if (op.kind === 'addItem') {
    const id = (output as { id: number }).id;
    return {
      checklist: {
        ...ctx.checklist,
        items: ctx.checklist.items.map(i => (i.key === op.key ? { ...i, key: `i${id}`, id } : i)),
      },
    };
  }
  return {};
}

/** Puts back what a declined request had changed. */
function applyFail(ctx: BoardContext, op: Op, message: string): Partial<BoardContext> {
  const text = (label: string) => `${label}: ${message}`;
  switch (op.kind) {
    case 'move': {
      const at = locate(ctx.cols, `c${op.cardId}`);
      if (!at) return { moveError: text('move error') };
      const cols = insertAt(removeKey(ctx.cols, at.card.key), op.from.column, op.from.index, at.card);
      return { cols, moveError: text('move error') };
    }
    case 'add':
      return { cols: removeKey(ctx.cols, op.key), addError: text('add error') };
    case 'rename':
      return {
        cols: updateCard(ctx.cols, c => c.id === op.cardId, c => ({ ...c, title: op.prev })),
        renameError: ctx.selectedId === op.cardId ? text('rename error') : ctx.renameError,
      };
    case 'archive': {
      const present = locate(ctx.cols, op.card.key) !== null;
      return {
        cols: present ? ctx.cols : insertAt(ctx.cols, op.column, op.index, op.card),
        archiveError: text('archive error'),
      };
    }
    case 'toggle': {
      if (ctx.selectedId !== op.cardId) return {};
      return {
        checklist: {
          ...ctx.checklist,
          items: ctx.checklist.items.map(i => (i.key === op.key ? { ...i, done: op.prev } : i)),
        },
        itemError: text('item error'),
      };
    }
    case 'addItem': {
      if (ctx.selectedId !== op.cardId) return {};
      return {
        checklist: { ...ctx.checklist, items: ctx.checklist.items.filter(i => i.key !== op.key) },
        itemError: text('item error'),
      };
    }
  }
}

const boardSetup = setup({
  types: {
    context: {} as BoardContext,
    events: {} as BoardEvent,
  },
  actors: {
    loadColumn: fromPromise<BoardCard[], Column>(async ({ input }) => (await fetchCards(input)).map(toCard)),
    loadChecklist: fromPromise<ChecklistItem[], number>(async ({ input }) => (await fetchChecklist(input)).map(toItem)),
    runWrite,
  },
});

/** Starts a write and bumps the write sequence, so no refresh already out can land over it. */
function startBoardWrite(ctx: BoardContext, spawn: Spawn, run: () => Promise<unknown>, op: Op) {
  return { ...startWrite(ctx, spawn, run, op), writeSeq: ctx.writeSeq + 1 };
}

const EMPTY_CHECKLIST: BoardContext['checklist'] = { status: 'loading', items: [], error: null };

export const boardMachine = boardSetup.createMachine({
  id: 'board',
  type: 'parallel',
  context: {
    cols: { todo: [], doing: [], done: [] },
    colError: { todo: null, doing: null, done: null },
    ops: {},
    nextOp: 1,
    writeSeq: 0,
    refreshSeq: 0,
    selectedId: null,
    checklist: EMPTY_CHECKLIST,
    moveError: null,
    addError: null,
    renameError: null,
    archiveError: null,
    itemError: null,
  },
  states: {
    columns: {
      type: 'parallel',
      states: {
        todo: {
          initial: 'loading',
          states: {
            loading: {
              invoke: {
                src: 'loadColumn',
                input: 'todo',
                onDone: {
                  target: 'ready',
                  actions: assign({
                    cols: ({ context, event }) => ({ ...context.cols, todo: event.output }),
                  }),
                },
                onError: {
                  target: 'failed',
                  actions: assign({
                    colError: ({ context, event }) => ({ ...context.colError, todo: messageOf(event.error) }),
                  }),
                },
              },
            },
            ready: {
              on: { REFRESH_COLUMNS: 'refreshing' },
            },
            refreshing: {
              invoke: {
                src: 'loadColumn',
                input: 'todo',
                onDone: [
                  {
                    guard: ({ context }) => context.writeSeq === context.refreshSeq,
                    target: 'ready',
                    actions: assign({
                      cols: ({ context, event }) => ({ ...context.cols, todo: event.output }),
                    }),
                  },
                  { target: 'ready' },
                ],
                onError: { target: 'ready' },
              },
              on: { REFRESH_COLUMNS: { target: 'refreshing', reenter: true } },
            },
            failed: {
              on: {
                RETRY: {
                  guard: ({ event }) => event.column === 'todo',
                  target: 'loading',
                  actions: assign({
                    colError: ({ context }) => ({ ...context.colError, todo: null }),
                  }),
                },
              },
            },
          },
        },
        doing: {
          initial: 'loading',
          states: {
            loading: {
              invoke: {
                src: 'loadColumn',
                input: 'doing',
                onDone: {
                  target: 'ready',
                  actions: assign({
                    cols: ({ context, event }) => ({ ...context.cols, doing: event.output }),
                  }),
                },
                onError: {
                  target: 'failed',
                  actions: assign({
                    colError: ({ context, event }) => ({ ...context.colError, doing: messageOf(event.error) }),
                  }),
                },
              },
            },
            ready: {
              on: { REFRESH_COLUMNS: 'refreshing' },
            },
            refreshing: {
              invoke: {
                src: 'loadColumn',
                input: 'doing',
                onDone: [
                  {
                    guard: ({ context }) => context.writeSeq === context.refreshSeq,
                    target: 'ready',
                    actions: assign({
                      cols: ({ context, event }) => ({ ...context.cols, doing: event.output }),
                    }),
                  },
                  { target: 'ready' },
                ],
                onError: { target: 'ready' },
              },
              on: { REFRESH_COLUMNS: { target: 'refreshing', reenter: true } },
            },
            failed: {
              on: {
                RETRY: {
                  guard: ({ event }) => event.column === 'doing',
                  target: 'loading',
                  actions: assign({
                    colError: ({ context }) => ({ ...context.colError, doing: null }),
                  }),
                },
              },
            },
          },
        },
        done: {
          initial: 'loading',
          states: {
            loading: {
              invoke: {
                src: 'loadColumn',
                input: 'done',
                onDone: {
                  target: 'ready',
                  actions: assign({
                    cols: ({ context, event }) => ({ ...context.cols, done: event.output }),
                  }),
                },
                onError: {
                  target: 'failed',
                  actions: assign({
                    colError: ({ context, event }) => ({ ...context.colError, done: messageOf(event.error) }),
                  }),
                },
              },
            },
            ready: {
              on: { REFRESH_COLUMNS: 'refreshing' },
            },
            refreshing: {
              invoke: {
                src: 'loadColumn',
                input: 'done',
                onDone: [
                  {
                    guard: ({ context }) => context.writeSeq === context.refreshSeq,
                    target: 'ready',
                    actions: assign({
                      cols: ({ context, event }) => ({ ...context.cols, done: event.output }),
                    }),
                  },
                  { target: 'ready' },
                ],
                onError: { target: 'ready' },
              },
              on: { REFRESH_COLUMNS: { target: 'refreshing', reenter: true } },
            },
            failed: {
              on: {
                RETRY: {
                  guard: ({ event }) => event.column === 'done',
                  target: 'loading',
                  actions: assign({
                    colError: ({ context }) => ({ ...context.colError, done: null }),
                  }),
                },
              },
            },
          },
        },
      },
    },
    selection: {
      initial: 'none',
      states: {
        none: {
          on: {
            SELECT: {
              guard: ({ context, event }) => canSelect(context, event.key),
              target: 'selected',
              actions: assign(({ context, event }) => {
                const at = locate(context.cols, event.key);
                return {
                  selectedId: at?.card.id ?? null,
                  checklist: EMPTY_CHECKLIST,
                  renameError: null,
                  itemError: null,
                };
              }),
            },
          },
        },
        selected: {
          invoke: {
            src: 'loadChecklist',
            input: ({ context }) => context.selectedId ?? 0,
            onDone: {
              actions: assign({
                checklist: ({ event }) => ({ status: 'ready', items: event.output, error: null }),
              }),
            },
            onError: {
              actions: assign({
                checklist: ({ event }) => ({ status: 'error', items: [], error: messageOf(event.error) }),
              }),
            },
          },
          on: {
            SELECT: {
              guard: ({ context, event }) => canSelect(context, event.key),
              target: 'selected',
              reenter: true,
              actions: assign(({ context, event }) => {
                const at = locate(context.cols, event.key);
                return {
                  selectedId: at?.card.id ?? null,
                  checklist: EMPTY_CHECKLIST,
                  renameError: null,
                  itemError: null,
                };
              }),
            },
            RENAME: {
              guard: ({ context, event }) => event.title.trim() !== '' && selectedCardOf(context) !== null,
              actions: assign(({ context, event, spawn }) => {
                const card = selectedCardOf(context);
                if (card === null || card.id === null) return {};
                const id = card.id;
                const title = event.title.trim();
                return {
                  cols: updateCard(context.cols, c => c.id === id, c => ({ ...c, title })),
                  renameError: null,
                  ...startBoardWrite(context, spawn, () => renameCard(id, title), {
                    kind: 'rename',
                    cardId: id,
                    prev: card.title,
                  }),
                };
              }),
            },
            ARCHIVE: {
              guard: ({ context }) => selectedCardOf(context) !== null,
              target: 'none',
              actions: assign(({ context, spawn }) => {
                const card = selectedCardOf(context);
                if (card === null || card.id === null) return {};
                const at = locate(context.cols, card.key);
                if (at === null) return {};
                const id = card.id;
                return {
                  cols: removeKey(context.cols, card.key),
                  selectedId: null,
                  checklist: EMPTY_CHECKLIST,
                  archiveError: null,
                  ...startBoardWrite(context, spawn, () => archiveCard(id), {
                    kind: 'archive',
                    card,
                    column: at.column,
                    index: at.index,
                  }),
                };
              }),
            },
            TOGGLE_ITEM: {
              guard: ({ context, event }) =>
                context.checklist.status === 'ready' &&
                context.checklist.items.some(i => i.key === event.key && i.id !== null),
              actions: assign(({ context, event, spawn }) => {
                const item = context.checklist.items.find(i => i.key === event.key);
                const cardId = context.selectedId;
                if (!item || item.id === null || cardId === null) return {};
                const itemId = item.id;
                const done = !item.done;
                return {
                  checklist: {
                    ...context.checklist,
                    items: context.checklist.items.map(i => (i.key === event.key ? { ...i, done } : i)),
                  },
                  itemError: null,
                  ...startBoardWrite(context, spawn, () => toggleItem(cardId, itemId, done), {
                    kind: 'toggle',
                    cardId,
                    key: event.key,
                    prev: item.done,
                  }),
                };
              }),
            },
            ADD_ITEM: {
              guard: ({ context, event }) =>
                context.checklist.status === 'ready' && context.selectedId !== null && event.text.trim() !== '',
              actions: assign(({ context, event, spawn }) => {
                const cardId = context.selectedId;
                if (cardId === null) return {};
                const text = event.text.trim();
                const key = `n${context.nextOp}`;
                return {
                  checklist: {
                    ...context.checklist,
                    items: [...context.checklist.items, { key, id: null, text, done: false }],
                  },
                  itemError: null,
                  ...startBoardWrite(context, spawn, () => addItem(cardId, text), { kind: 'addItem', cardId, key }),
                };
              }),
            },
          },
        },
      },
    },
  },
  on: {
    REFRESH_BOARD: {
      // the board is shared: when the page is looked at again, re-read the columns, but never over writes in flight
      guard: ({ context }) => Object.keys(context.ops).length === 0,
      actions: [
        assign(({ context }) => ({ refreshSeq: context.writeSeq })),
        raise({ type: 'REFRESH_COLUMNS' }),
      ],
    },
    MOVE: {
      guard: ({ context, event }) => {
        const plan = planMove(context.cols, event.key, event.dir);
        return plan !== null && isWithinLimit(context.cols, plan);
      },
      actions: assign(({ context, event, spawn }) => {
        const plan = planMove(context.cols, event.key, event.dir);
        if (plan === null) return {};
        const cols = insertAt(removeKey(context.cols, plan.key), plan.to.column, plan.to.index, plan.card);
        return {
          cols,
          moveError: null,
          ...startBoardWrite(context, spawn, () => moveCard(plan.cardId, plan.to.column, plan.to.index), {
            kind: 'move',
            cardId: plan.cardId,
            from: plan.from,
          }),
        };
      }),
    },
    ADD_CARD: {
      guard: ({ event }) => event.title.trim() !== '',
      actions: assign(({ context, event, spawn }) => {
        const title = event.title.trim();
        const key = `n${context.nextOp}`;
        const card: BoardCard = { key, id: null, title, done: 0, total: 0 };
        return {
          cols: insertAt(context.cols, 'todo', context.cols.todo.length, card),
          addError: null,
          ...startBoardWrite(context, spawn, () => addCard('todo', title), { kind: 'add', key }),
        };
      }),
    },
    OP_OK: [
      {
        guard: ({ context, event }) => Object.keys(context.ops).every(k => k === event.opId),
        actions: [
          stopChild(({ event }) => event.opId),
          assign(({ context, event }) => {
            const op = context.ops[event.opId];
            return {
              ops: withoutKey(context.ops, event.opId),
              ...(op ? applyOk(context, op, event.output) : {}),
            };
          }),
          assign(({ context }) => ({ refreshSeq: context.writeSeq })),
          raise({ type: 'REFRESH_COLUMNS' }),
        ],
      },
      {
        actions: [
          stopChild(({ event }) => event.opId),
          assign(({ context, event }) => {
            const op = context.ops[event.opId];
            return {
              ops: withoutKey(context.ops, event.opId),
              ...(op ? applyOk(context, op, event.output) : {}),
            };
          }),
        ],
      },
    ],
    OP_FAIL: [
      {
        guard: ({ context, event }) => Object.keys(context.ops).every(k => k === event.opId),
        actions: [
          stopChild(({ event }) => event.opId),
          assign(({ context, event }) => {
            const op = context.ops[event.opId];
            return {
              ops: withoutKey(context.ops, event.opId),
              ...(op ? applyFail(context, op, event.message) : {}),
            };
          }),
          assign(({ context }) => ({ refreshSeq: context.writeSeq })),
          raise({ type: 'REFRESH_COLUMNS' }),
        ],
      },
      {
        actions: [
          stopChild(({ event }) => event.opId),
          assign(({ context, event }) => {
            const op = context.ops[event.opId];
            return {
              ops: withoutKey(context.ops, event.opId),
              ...(op ? applyFail(context, op, event.message) : {}),
            };
          }),
        ],
      },
    ],
  },
});
