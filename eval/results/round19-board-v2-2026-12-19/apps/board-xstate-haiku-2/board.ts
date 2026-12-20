import { assign, fromPromise, setup, spawnChild } from "xstate";
import * as api from "./api.js";
import type { Card, Column, Item } from "./api.js";
import { messageOf, writeOp, type Pending, type Write, type WriteSettled } from "./writes.js";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAME: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const DOING_LIMIT = 3;

export type ErrorKind = "move" | "add" | "rename" | "archive" | "item";

export type BoardContext = {
  /** the server's columns, as last answered (accepted writes applied) */
  cards: Record<Column, Card[]>;
  columnErrors: Partial<Record<Column, string>>;
  /** the checklists loaded so far, by card id (accepted writes applied) */
  items: Partial<Record<number, Item[]>>;
  selectedId: number | null;
  /** counts selections, so the detail restarts its inputs each time a card is picked */
  selections: number;
  checklistError: string | null;
  /** writes still in the air, oldest first; they are shown on top of the server's data */
  ops: Pending[];
  errors: Partial<Record<ErrorKind, string>>;
};

type MoveEvent = { type: "MOVE"; opId: string; id: number; column: Column; index: number };

export type BoardEvent =
  | { type: "RETRY"; column: Column }
  | { type: "SELECT"; id: number }
  | MoveEvent
  | { type: "ADD"; opId: string; title: string }
  | { type: "RENAME"; opId: string; id: number; title: string }
  | { type: "ARCHIVE"; opId: string; id: number }
  | { type: "TOGGLE"; opId: string; cardId: number; itemId: number; done: boolean }
  | { type: "ADD_ITEM"; opId: string; cardId: number; text: string }
  | WriteSettled;

type Ev<T extends BoardEvent["type"]> = Extract<BoardEvent, { type: T }>;

export type Row = { key: string; id: number | null; title: string; done: number; total: number };
export type ItemRow = { key: string; id: number | null; text: string; done: boolean };
export type Shown = Record<Column, Row[]>;

const fetchCardsLogic = fromPromise<Card[], Column>(({ input }) => api.fetchCards(input));
const fetchChecklistLogic = fromPromise<Item[], number | null>(({ input }) =>
  input === null ? Promise.resolve([]) : api.fetchChecklist(input),
);

const moveWrite = (e: Pick<MoveEvent, "id" | "column" | "index">): Write => ({
  kind: "move",
  id: e.id,
  column: e.column,
  index: e.index,
});

function without(errors: BoardContext["errors"], ...keys: ErrorKind[]): BoardContext["errors"] {
  const next = { ...errors };
  for (const k of keys) delete next[k];
  return next;
}

function errorKind(w: Write): ErrorKind {
  switch (w.kind) {
    case "move":
      return "move";
    case "add":
      return "add";
    case "rename":
      return "rename";
    case "archive":
    case "restore":
      return "archive";
    case "toggle":
    case "addItem":
      return "item";
  }
}

/** Moves a card to `index` of column `to`, wherever it is now. */
function moveIn<T extends { id: number | null }>(
  cols: Record<Column, T[]>,
  id: number,
  to: Column,
  index: number,
): Record<Column, T[]> {
  const next: Record<Column, T[]> = { todo: cols.todo.slice(), doing: cols.doing.slice(), done: cols.done.slice() };
  let moved: T | undefined;
  for (const c of COLUMNS) {
    const i = next[c].findIndex(r => r.id === id);
    if (i !== -1) {
      moved = next[c].splice(i, 1)[0];
      break;
    }
  }
  if (moved) next[to].splice(Math.min(index, next[to].length), 0, moved);
  return next;
}

function cardRow(c: Card): Row {
  return { key: `c${c.id}`, id: c.id, title: c.title, done: c.done, total: c.total };
}

/** Changes the one card with this id, wherever it is. */
function editIn<T extends { id: number | null }>(
  cols: Record<Column, T[]>,
  id: number,
  f: (t: T) => T,
): Record<Column, T[]> {
  return {
    todo: cols.todo.map(r => (r.id === id ? f(r) : r)),
    doing: cols.doing.map(r => (r.id === id ? f(r) : r)),
    done: cols.done.map(r => (r.id === id ? f(r) : r)),
  };
}

/** The board as the user sees it: the server's columns with the writes still in the air applied. */
export function shownColumns(ctx: BoardContext): Shown {
  let cols: Shown = {
    todo: ctx.cards.todo.map(cardRow),
    doing: ctx.cards.doing.map(cardRow),
    done: ctx.cards.done.map(cardRow),
  };
  for (const { opId, write: w } of ctx.ops) {
    switch (w.kind) {
      case "move":
        cols = moveIn(cols, w.id, w.column, w.index);
        break;
      case "rename":
        for (const c of COLUMNS) cols[c] = cols[c].map(r => (r.id === w.id ? { ...r, title: w.title } : r));
        break;
      case "archive":
        for (const c of COLUMNS) cols[c] = cols[c].filter(r => r.id !== w.id);
        break;
      case "add":
        cols = { ...cols, todo: [...cols.todo, { key: opId, id: null, title: w.title, done: 0, total: 0 }] };
        break;
      case "toggle": {
        const delta = w.done ? 1 : -1;
        cols = editIn(cols, w.cardId, r => ({ ...r, done: r.done + delta }));
        break;
      }
      case "addItem":
        cols = editIn(cols, w.cardId, r => ({ ...r, total: r.total + 1 }));
        break;
      default:
        break;
    }
  }
  return cols;
}

/** A card's checklist as the user sees it. */
export function shownItems(ctx: BoardContext, cardId: number): ItemRow[] {
  let items: ItemRow[] = (ctx.items[cardId] ?? []).map(i => ({ key: `i${i.id}`, id: i.id, text: i.text, done: i.done }));
  for (const { opId, write: w } of ctx.ops) {
    if (w.kind === "toggle" && w.cardId === cardId) {
      items = items.map(i => (i.id === w.itemId ? { ...i, done: w.done } : i));
    } else if (w.kind === "addItem" && w.cardId === cardId) {
      items = [...items, { key: opId, id: null, text: w.text, done: false }];
    }
  }
  return items;
}

export function findRow(shown: Shown, id: number): { column: Column; row: Row } | undefined {
  for (const column of COLUMNS) {
    const row = shown[column].find(r => r.id === id);
    if (row) return { column, row };
  }
  return undefined;
}

export type MoveOption = { dir: "left" | "right" | "up" | "down"; column: Column; index: number; disabled: boolean };

/** The move buttons a card has: only those with somewhere to go, disabled when the server would refuse for now. */
export function moveOptions(shown: Shown, column: Column, idx: number, ready: Record<Column, boolean>): MoveOption[] {
  const out: MoveOption[] = [];
  const ci = COLUMNS.indexOf(column);
  const blocked = (to: Column) => !ready[to] || (to === "doing" && shown.doing.length >= DOING_LIMIT);
  if (ci > 0) {
    const to = COLUMNS[ci - 1];
    out.push({ dir: "left", column: to, index: shown[to].length, disabled: blocked(to) });
  }
  if (ci < COLUMNS.length - 1) {
    const to = COLUMNS[ci + 1];
    out.push({ dir: "right", column: to, index: shown[to].length, disabled: blocked(to) });
  }
  if (idx > 0) out.push({ dir: "up", column, index: idx - 1, disabled: false });
  if (idx < shown[column].length - 1) out.push({ dir: "down", column, index: idx + 1, disabled: false });
  return out;
}

function settle(ctx: BoardContext, ev: WriteSettled): Partial<BoardContext> {
  const op = ctx.ops.find(o => o.opId === ev.opId);
  if (!op) return {};
  const ops = ctx.ops.filter(o => o !== op);
  const w = op.write;
  if (!ev.ok) return { ops, errors: { ...ctx.errors, [errorKind(w)]: ev.message } };
  switch (w.kind) {
    case "move":
      return { ops, cards: moveIn(ctx.cards, w.id, w.column, w.index) };
    case "rename":
      return {
        ops,
        cards: Object.fromEntries(
          COLUMNS.map(c => [c, ctx.cards[c].map(card => (card.id === w.id ? { ...card, title: w.title } : card))]),
        ) as Record<Column, Card[]>,
      };
    case "archive":
      return {
        ops,
        cards: Object.fromEntries(
          COLUMNS.map(c => [c, ctx.cards[c].filter(card => card.id !== w.id)]),
        ) as Record<Column, Card[]>,
      };
    case "add":
      return {
        ops,
        cards: { ...ctx.cards, todo: [...ctx.cards.todo, { id: ev.id, title: w.title, done: 0, total: 0 }] },
      };
    case "toggle":
      return {
        ops,
        cards: editIn(ctx.cards, w.cardId, c => ({ ...c, done: c.done + (w.done ? 1 : -1) })),
        items: updateItems(ctx.items, w.cardId, its => its.map(i => (i.id === w.itemId ? { ...i, done: w.done } : i))),
      };
    case "addItem":
      return {
        ops,
        cards: editIn(ctx.cards, w.cardId, c => ({ ...c, total: c.total + 1 })),
        items: updateItems(ctx.items, w.cardId, its => [...its, { id: ev.id, text: w.text, done: false }]),
      };
    case "restore":
      return { ops };
  }
}

function updateItems(
  items: BoardContext["items"],
  cardId: number,
  f: (its: Item[]) => Item[],
): BoardContext["items"] {
  const cur = items[cardId];
  if (cur === undefined) return items;
  return { ...items, [cardId]: f(cur) };
}

export const boardMachine = setup({
  types: {
    context: {} as BoardContext,
    events: {} as BoardEvent,
  },
  actors: {
    fetchCards: fetchCardsLogic,
    fetchChecklist: fetchChecklistLogic,
    writeOp,
  },
}).createMachine({
  id: "board",
  type: "parallel",
  context: {
    cards: { todo: [], doing: [], done: [] },
    columnErrors: {},
    items: {},
    selectedId: null,
    selections: 0,
    checklistError: null,
    ops: [],
    errors: {},
  },
  states: {
    todo: {
      initial: "loading",
      states: {
        loading: {
          invoke: {
            src: "fetchCards",
            input: "todo",
            onDone: {
              target: "ready",
              actions: assign({ cards: ({ context, event }) => ({ ...context.cards, todo: event.output }) }),
            },
            onError: {
              target: "error",
              actions: assign({ columnErrors: ({ context, event }) => ({ ...context.columnErrors, todo: messageOf(event.error) }) }),
            },
          },
        },
        ready: {},
        error: {
          on: { RETRY: { target: "loading", guard: ({ event }) => event.column === "todo" } },
        },
      },
    },
    doing: {
      initial: "loading",
      states: {
        loading: {
          invoke: {
            src: "fetchCards",
            input: "doing",
            onDone: {
              target: "ready",
              actions: assign({ cards: ({ context, event }) => ({ ...context.cards, doing: event.output }) }),
            },
            onError: {
              target: "error",
              actions: assign({ columnErrors: ({ context, event }) => ({ ...context.columnErrors, doing: messageOf(event.error) }) }),
            },
          },
        },
        ready: {},
        error: {
          on: { RETRY: { target: "loading", guard: ({ event }) => event.column === "doing" } },
        },
      },
    },
    done: {
      initial: "loading",
      states: {
        loading: {
          invoke: {
            src: "fetchCards",
            input: "done",
            onDone: {
              target: "ready",
              actions: assign({ cards: ({ context, event }) => ({ ...context.cards, done: event.output }) }),
            },
            onError: {
              target: "error",
              actions: assign({ columnErrors: ({ context, event }) => ({ ...context.columnErrors, done: messageOf(event.error) }) }),
            },
          },
        },
        ready: {},
        error: {
          on: { RETRY: { target: "loading", guard: ({ event }) => event.column === "done" } },
        },
      },
    },

    detail: {
      initial: "none",
      states: {
        none: {
          on: {
            SELECT: {
              target: "selected",
              actions: assign({
                selectedId: ({ event }) => event.id,
                selections: ({ context }) => context.selections + 1,
                checklistError: null,
                errors: ({ context }) => without(context.errors, "rename", "item"),
              }),
            },
          },
        },
        selected: {
          initial: "loading",
          on: {
            SELECT: {
              target: ".loading",
              actions: assign({
                selectedId: ({ event }) => event.id,
                selections: ({ context }) => context.selections + 1,
                checklistError: null,
                errors: ({ context }) => without(context.errors, "rename", "item"),
              }),
            },
            ARCHIVE: {
              target: "none",
              actions: assign(({ context, event, spawn }) => {
                spawn("writeOp", {
                  id: event.opId,
                  input: { opId: event.opId, write: { kind: "archive", id: event.id } },
                });
                return {
                  selectedId: null,
                  checklistError: null,
                  errors: without(context.errors, "archive"),
                  ops: [...context.ops, { opId: event.opId, write: { kind: "archive", id: event.id } }],
                };
              }),
            },
          },
          states: {
            loading: {
              invoke: {
                src: "fetchChecklist",
                input: ({ context }) => context.selectedId,
                onDone: {
                  target: "ready",
                  actions: assign({
                    items: ({ context, event }) =>
                      context.selectedId === null ? context.items : { ...context.items, [context.selectedId]: event.output },
                  }),
                },
                onError: {
                  target: "error",
                  actions: assign({ checklistError: ({ event }) => messageOf(event.error) }),
                },
              },
            },
            ready: {},
            error: {},
          },
        },
      },
    },
  },
  on: {
    MOVE: {
      actions: assign(({ context, event, spawn }) => {
        const write = moveWrite(event);
        spawn("writeOp", { id: event.opId, input: { opId: event.opId, write } });
        return { errors: without(context.errors, "move"), ops: [...context.ops, { opId: event.opId, write }] };
      }),
    },
    ADD: {
      actions: assign(({ context, event, spawn }) => {
        const write: Write = { kind: "add", column: "todo", title: event.title };
        spawn("writeOp", { id: event.opId, input: { opId: event.opId, write } });
        return { errors: without(context.errors, "add"), ops: [...context.ops, { opId: event.opId, write }] };
      }),
    },
    RENAME: {
      actions: assign(({ context, event, spawn }) => {
        const write: Write = { kind: "rename", id: event.id, title: event.title };
        spawn("writeOp", { id: event.opId, input: { opId: event.opId, write } });
        return { errors: without(context.errors, "rename"), ops: [...context.ops, { opId: event.opId, write }] };
      }),
    },
    TOGGLE: {
      actions: assign(({ context, event, spawn }) => {
        const write: Write = { kind: "toggle", cardId: event.cardId, itemId: event.itemId, done: event.done };
        spawn("writeOp", { id: event.opId, input: { opId: event.opId, write } });
        return { errors: without(context.errors, "item"), ops: [...context.ops, { opId: event.opId, write }] };
      }),
    },
    ADD_ITEM: {
      actions: assign(({ context, event, spawn }) => {
        const write: Write = { kind: "addItem", cardId: event.cardId, text: event.text };
        spawn("writeOp", { id: event.opId, input: { opId: event.opId, write } });
        return { errors: without(context.errors, "item"), ops: [...context.ops, { opId: event.opId, write }] };
      }),
    },
    WRITE_SETTLED: {
      actions: assign(({ context, event }) => settle(context, event)),
    },
  },
});
