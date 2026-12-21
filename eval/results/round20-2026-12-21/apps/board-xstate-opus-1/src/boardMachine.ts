import { assign, enqueueActions, fromPromise, setup } from "xstate";
import * as api from "./api.js";
import {
  boardView,
  isStale,
  listView,
  locate,
  messageOf,
  moveTarget,
  opKey,
  type BoardData,
  type Card,
  type Column,
  type Direction,
  type Item,
  type Op,
  type WriteResult,
} from "./model";
import { writeMachine, type WriteEvent } from "./writeMachine";

export type Drafts = { newCard: string; title: string; item: string };
export type Errors = { move: string; add: string; archive: string; rename: string; item: string };

export type BoardContext = BoardData & {
  /** sequence number of the next write */
  seq: number;
  /** cards this page added, by the sequence number of their add, so that adds answered out of order keep their order */
  addedBy: Record<number, number>;
  /** the same for checklist items, by item id */
  itemAddedBy: Record<number, number>;
  /** columns whose cards have loaded */
  ready: Record<Column, boolean>;
  columnErrors: Record<Column, string>;
  selectedId: number | null;
  checklistError: string;
  drafts: Drafts;
  errors: Errors;
};

export type BoardEvent =
  | { type: "retry"; column: Column }
  | { type: "select"; id: number }
  | { type: "draft"; field: keyof Drafts; value: string }
  | { type: "move"; id: number; dir: Direction }
  | { type: "addCard" }
  | { type: "rename" }
  | { type: "archive" }
  | { type: "toggle"; itemId: number }
  | { type: "addItem" }
  | WriteEvent;

const NO_ERRORS: Errors = { move: "", add: "", archive: "", rename: "", item: "" };
const NO_DRAFTS: Drafts = { newCard: "", title: "", item: "" };

// ---------------------------------------------------------------------------------------------------------------
// Pure state changes

function withCounts(base: Record<Column, Card[]>, cardId: number, items: Item[]): Record<Column, Card[]> {
  const done = items.filter(i => i.done).length;
  const total = items.length;
  return {
    todo: base.todo.map(c => (c.id === cardId ? { ...c, done, total } : c)),
    doing: base.doing.map(c => (c.id === cardId ? { ...c, done, total } : c)),
    done: base.done.map(c => (c.id === cardId ? { ...c, done, total } : c)),
  };
}

function without(base: Record<Column, Card[]>, cardId: number): Record<Column, Card[]> {
  return {
    todo: base.todo.filter(c => c.id !== cardId),
    doing: base.doing.filter(c => c.id !== cardId),
    done: base.done.filter(c => c.id !== cardId),
  };
}

function findBase(base: Record<Column, Card[]>, cardId: number): Card | undefined {
  return base.todo.find(c => c.id === cardId) ?? base.doing.find(c => c.id === cardId) ?? base.done.find(c => c.id === cardId);
}

type Plan = { op: Op; patch: Partial<BoardContext> };

/** The write an event starts, from the board as it is shown — or null when it has nothing to do. */
function planWrite(context: BoardContext, event: BoardEvent): Plan | null {
  const seq = context.seq;
  const cols = boardView(context);
  switch (event.type) {
    case "move": {
      const at = locate(cols, event.id);
      if (!at) return null;
      const to = moveTarget(cols, context.ready, at.column, at.index, event.dir);
      if (!to || to.blocked) return null;
      return {
        op: { kind: "move", seq, cardId: event.id, column: to.column, index: to.index },
        patch: { errors: { ...context.errors, move: "" } },
      };
    }
    case "addCard": {
      const title = context.drafts.newCard.trim();
      if (!title || !context.ready.todo) return null;
      return {
        op: { kind: "add", seq, column: "todo", title },
        patch: { drafts: { ...context.drafts, newCard: "" }, errors: { ...context.errors, add: "" } },
      };
    }
    case "rename": {
      const title = context.drafts.title.trim();
      const id = context.selectedId;
      if (!title || id === null || !locate(cols, id)) return null;
      return {
        op: { kind: "rename", seq, cardId: id, title },
        patch: { drafts: { ...context.drafts, title: "" }, errors: { ...context.errors, rename: "" } },
      };
    }
    case "archive": {
      const id = context.selectedId;
      if (id === null || !locate(cols, id)) return null;
      return {
        op: { kind: "archive", seq, cardId: id },
        patch: {
          selectedId: null,
          checklistError: "",
          drafts: { ...context.drafts, title: "", item: "" },
          errors: { ...context.errors, archive: "", rename: "", item: "" },
        },
      };
    }
    case "toggle": {
      const id = context.selectedId;
      if (id === null) return null;
      const item = listView(context, id)?.find(i => i.id === event.itemId);
      if (!item) return null;
      return {
        op: { kind: "toggle", seq, cardId: id, itemId: event.itemId, done: !item.done },
        patch: { errors: { ...context.errors, item: "" } },
      };
    }
    case "addItem": {
      const text = context.drafts.item.trim();
      const id = context.selectedId;
      if (!text || id === null || !listView(context, id)) return null;
      return {
        op: { kind: "addItem", seq, cardId: id, text },
        patch: { drafts: { ...context.drafts, item: "" }, errors: { ...context.errors, item: "" } },
      };
    }
    default:
      return null;
  }
}

/** The server accepted a write: it becomes part of what the server said. */
function accepted(context: BoardContext, seq: number, result: WriteResult): Partial<BoardContext> {
  const op = context.ops.find(o => o.seq === seq);
  if (!op) return {};
  const ops = context.ops.filter(o => o.seq !== seq);
  // An answer to an older write than one already accepted for the same thing changes nothing.
  if (isStale(op, context.folded)) return { ops };
  const key = opKey(op);
  const folded = key ? { ...context.folded, [key]: seq } : context.folded;
  const { base, lists } = context;

  if (op.kind === "move" && result.kind === "move") {
    const card = findBase(base, op.cardId);
    if (!card) return { ops, folded };
    const next = without(base, op.cardId);
    const target = [...next[op.column]];
    target.splice(Math.min(op.index, target.length), 0, card);
    return { ops, folded, base: { ...next, [op.column]: target } };
  }
  if (op.kind === "add" && result.kind === "add") {
    if (findBase(base, result.id)) return { ops, folded };
    const card: Card = { id: result.id, title: result.title, done: 0, total: 0 };
    const column = [...base[op.column]];
    const later = column.findIndex(c => (context.addedBy[c.id] ?? -1) > op.seq);
    column.splice(later < 0 ? column.length : later, 0, card);
    return { ops, folded, base: { ...base, [op.column]: column }, addedBy: { ...context.addedBy, [result.id]: op.seq } };
  }
  if (op.kind === "rename" && result.kind === "rename") {
    const rename = (cs: Card[]) => cs.map(c => (c.id === op.cardId ? { ...c, title: result.title } : c));
    return { ops, folded, base: { todo: rename(base.todo), doing: rename(base.doing), done: rename(base.done) } };
  }
  if (op.kind === "archive") {
    const rest = { ...lists };
    delete rest[op.cardId];
    return { ops, folded, base: without(base, op.cardId), lists: rest };
  }
  if (op.kind === "toggle" && result.kind === "toggle") {
    const items = lists[op.cardId];
    if (!items) return { ops, folded };
    const next = items.map(i => (i.id === op.itemId ? { ...i, done: result.done } : i));
    return { ops, folded, lists: { ...lists, [op.cardId]: next }, base: withCounts(base, op.cardId, next) };
  }
  if (op.kind === "addItem" && result.kind === "addItem") {
    const items = lists[op.cardId];
    if (!items) return { ops, folded };
    if (items.some(i => i.id === result.item.id)) return { ops, folded };
    const next = [...items];
    const later = next.findIndex(i => (context.itemAddedBy[i.id] ?? -1) > op.seq);
    next.splice(later < 0 ? next.length : later, 0, result.item);
    return {
      ops,
      folded,
      lists: { ...lists, [op.cardId]: next },
      base: withCounts(base, op.cardId, next),
      itemAddedBy: { ...context.itemAddedBy, [result.item.id]: op.seq },
    };
  }
  return { ops, folded };
}

/** The server declined a write: it is taken off what is shown, and its error is shown. */
function declined(context: BoardContext, seq: number, message: string): Partial<BoardContext> {
  const op = context.ops.find(o => o.seq === seq);
  if (!op) return {};
  const ops = context.ops.filter(o => o.seq !== seq);
  const errors = { ...context.errors };
  switch (op.kind) {
    case "move": errors.move = `move error: ${message}`; break;
    case "add": errors.add = `add error: ${message}`; break;
    case "archive": errors.archive = `archive error: ${message}`; break;
    case "rename":
      if (context.selectedId === op.cardId) errors.rename = `rename error: ${message}`;
      break;
    case "toggle":
    case "addItem":
      if (context.selectedId === op.cardId) errors.item = `item error: ${message}`;
      break;
    default: break;
  }
  return { ops, errors };
}

// ---------------------------------------------------------------------------------------------------------------

export const fetchCards = fromPromise<Card[], { column: Column }>(({ input }) => api.fetchCards(input.column));
export const fetchChecklist = fromPromise<Item[], { cardId: number }>(({ input }) => api.fetchChecklist(input.cardId));

export const boardMachine = setup({
  types: {
    context: {} as BoardContext,
    events: {} as BoardEvent,
  },
  actors: { fetchCards, fetchChecklist, writeMachine },
  guards: {
    isColumn: ({ event }, params: { column: Column }) => event.type === "retry" && event.column === params.column,
    isOtherCard: ({ context, event }) =>
      event.type === "select" && event.id !== context.selectedId && locate(boardView(context), event.id) !== null,
    selectionOnBoard: ({ context }) => context.selectedId !== null && locate(boardView(context), context.selectedId) !== null,
  },
  actions: {
    columnLoading: assign(({ context }, params: { column: Column }) => ({
      ready: { ...context.ready, [params.column]: false },
      columnErrors: { ...context.columnErrors, [params.column]: "" },
    })),
    columnLoaded: assign(({ context }, params: { column: Column; cards: Card[] }) => {
      let base = { ...context.base, [params.column]: params.cards };
      // The column is newer than the checklists known for its cards, except the one on screen and those with
      // writes still out: those keep counting their checklist.
      const lists = { ...context.lists };
      for (const card of params.cards) {
        const items = lists[card.id];
        if (!items) continue;
        const busy = card.id === context.selectedId || context.ops.some(op => (op.kind === "toggle" || op.kind === "addItem") && op.cardId === card.id);
        if (busy) base = withCounts(base, card.id, items);
        else delete lists[card.id];
      }
      return { base, lists, ready: { ...context.ready, [params.column]: true } };
    }),
    columnFailed: assign(({ context }, params: { column: Column; message: string }) => ({
      ready: { ...context.ready, [params.column]: false },
      columnErrors: { ...context.columnErrors, [params.column]: `error: ${params.message}` },
    })),
    selectCard: assign(({ context, event }) => {
      if (event.type !== "select") return {};
      return {
        selectedId: event.id,
        checklistError: "",
        drafts: { ...context.drafts, title: "", item: "" },
        errors: { ...context.errors, rename: "", item: "" },
      };
    }),
    checklistLoaded: assign(({ context }, params: { cardId: number; items: Item[] }) => ({
      lists: { ...context.lists, [params.cardId]: params.items },
      base: withCounts(context.base, params.cardId, params.items),
    })),
    checklistFailed: assign((_, params: { message: string }) => ({ checklistError: `checklist error: ${params.message}` })),
    setDraft: assign(({ context, event }) => {
      if (event.type !== "draft") return {};
      return { drafts: { ...context.drafts, [event.field]: event.value } };
    }),
    beginWrite: enqueueActions(({ context, event, enqueue }) => {
      const plan = planWrite(context, event);
      if (!plan) return;
      enqueue.assign({ ...plan.patch, ops: [...context.ops, plan.op], seq: plan.op.seq + 1 });
      enqueue.spawnChild("writeMachine", { id: `write-${plan.op.seq}`, input: plan.op });
    }),
    writeAccepted: assign(({ context, event }) => (event.type === "write.accepted" ? accepted(context, event.seq, event.result) : {})),
    writeDeclined: assign(({ context, event }) => (event.type === "write.declined" ? declined(context, event.seq, event.message) : {})),
  },
}).createMachine({
  id: "board",
  context: {
    base: { todo: [], doing: [], done: [] },
    lists: {},
    ops: [],
    folded: {},
    seq: 0,
    addedBy: {},
    itemAddedBy: {},
    ready: { todo: false, doing: false, done: false },
    columnErrors: { todo: "", doing: "", done: "" },
    selectedId: null,
    checklistError: "",
    drafts: NO_DRAFTS,
    errors: NO_ERRORS,
  },
  type: "parallel",
  on: {
    draft: { actions: "setDraft" },
    move: { actions: "beginWrite" },
    addCard: { actions: "beginWrite" },
    "write.accepted": { actions: "writeAccepted" },
    "write.declined": { actions: "writeDeclined" },
  },
  states: {
    columns: {
      type: "parallel",
      states: {
        todo: {
          initial: "loading",
          states: {
            loading: {
              entry: { type: "columnLoading", params: { column: "todo" } },
              invoke: {
                src: "fetchCards",
                input: { column: "todo" },
                onDone: { target: "ready", actions: { type: "columnLoaded", params: ({ event }) => ({ column: "todo", cards: event.output }) } },
                onError: { target: "failed", actions: { type: "columnFailed", params: ({ event }) => ({ column: "todo", message: messageOf(event.error) }) } },
              },
            },
            failed: { on: { retry: { guard: { type: "isColumn", params: { column: "todo" } }, target: "loading" } } },
            ready: {},
          },
        },
        doing: {
          initial: "loading",
          states: {
            loading: {
              entry: { type: "columnLoading", params: { column: "doing" } },
              invoke: {
                src: "fetchCards",
                input: { column: "doing" },
                onDone: { target: "ready", actions: { type: "columnLoaded", params: ({ event }) => ({ column: "doing", cards: event.output }) } },
                onError: { target: "failed", actions: { type: "columnFailed", params: ({ event }) => ({ column: "doing", message: messageOf(event.error) }) } },
              },
            },
            failed: { on: { retry: { guard: { type: "isColumn", params: { column: "doing" } }, target: "loading" } } },
            ready: {},
          },
        },
        done: {
          initial: "loading",
          states: {
            loading: {
              entry: { type: "columnLoading", params: { column: "done" } },
              invoke: {
                src: "fetchCards",
                input: { column: "done" },
                onDone: { target: "ready", actions: { type: "columnLoaded", params: ({ event }) => ({ column: "done", cards: event.output }) } },
                onError: { target: "failed", actions: { type: "columnFailed", params: ({ event }) => ({ column: "done", message: messageOf(event.error) }) } },
              },
            },
            failed: { on: { retry: { guard: { type: "isColumn", params: { column: "done" } }, target: "loading" } } },
            ready: {},
          },
        },
      },
    },
    detail: {
      initial: "empty",
      states: {
        empty: {
          on: { select: { guard: "isOtherCard", target: "selected", actions: "selectCard" } },
        },
        selected: {
          initial: "loading",
          on: {
            // Another card: its checklist loads afresh (the one still loading for this card is dropped).
            select: { guard: "isOtherCard", target: "selected", reenter: true, actions: "selectCard" },
            rename: { actions: "beginWrite" },
            archive: { guard: "selectionOnBoard", target: "empty", actions: "beginWrite" },
          },
          states: {
            loading: {
              invoke: {
                src: "fetchChecklist",
                input: ({ context }) => ({ cardId: context.selectedId ?? -1 }),
                onDone: { target: "loaded", actions: { type: "checklistLoaded", params: ({ context, event }) => ({ cardId: context.selectedId ?? -1, items: event.output }) } },
                onError: { target: "failed", actions: { type: "checklistFailed", params: ({ event }) => ({ message: messageOf(event.error) }) } },
              },
            },
            loaded: {
              on: {
                toggle: { actions: "beginWrite" },
                addItem: { actions: "beginWrite" },
              },
            },
            failed: {},
          },
        },
      },
    },
  },
});
