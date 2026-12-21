import { assign, enqueueActions, fromPromise, setup, type DoneActorEvent, type ErrorActorEvent } from "xstate";
import * as api from "./api";
import type { Card, Column, Item } from "./api";
import {
  COLUMNS, WIP_LIMIT, applyBoardOp, errorMessage, findCard, itemKey, realCards, shownBoard, shownChecklist,
  type Columns, type Confirmed, type Op,
} from "./model";
import { writeLogic, type WriteOutcome } from "./writes";

export type Direction = "left" | "right" | "up" | "down";

export type ColumnStatus = { status: "loading" } | { status: "ready" } | { status: "failed"; message: string };

type ScopedError = { cardId: number; message: string } | null;

/** An op as the UI asks for it; the machine numbers it. */
type NewOp = Op extends infer T ? (T extends Op ? Omit<T, "opId"> : never) : never;

export type BoardContext = {
  /** what the server last said, per column */
  cards: Columns;
  columns: Record<Column, ColumnStatus>;
  /** writes sent and not answered yet, oldest first */
  ops: Op[];
  nextOpId: number;
  /** done values the server last confirmed, for items with toggles out */
  confirmed: Confirmed;
  selectedId: number | null;
  /** the selected card's checklist as the server last said it */
  checklist: { cardId: number; items: Item[] } | null;
  checklistError: string | null;
  newCardDraft: string;
  titleDraft: string;
  itemDraft: string;
  moveError: string | null;
  addError: string | null;
  archiveError: string | null;
  renameError: ScopedError;
  itemError: ScopedError;
};

export type BoardEvent =
  | { type: "retry"; column: Column }
  | { type: "move"; id: number; dir: Direction }
  | { type: "newCard.change"; value: string }
  | { type: "newCard.submit" }
  | { type: "select"; id: number }
  | { type: "title.change"; value: string }
  | { type: "rename" }
  | { type: "archive" }
  | { type: "checklist.retry" }
  | { type: "toggle"; itemId: number }
  | { type: "item.change"; value: string }
  | { type: "item.submit" }
  | DoneActorEvent<Card[], `cards.${Column}`>
  | ErrorActorEvent<unknown, `cards.${Column}`>
  | DoneActorEvent<WriteOutcome, `write.${number}`>;

const fetchCardsLogic = fromPromise<Card[], { column: Column }>(({ input }) => api.fetchCards(input.column));
const fetchChecklistLogic = fromPromise<Item[], { cardId: number }>(({ input }) => api.fetchChecklist(input.cardId));

export const shown = (ctx: BoardContext) => shownBoard(ctx.cards, ctx.ops, ctx.confirmed);

const columnOf = (actorId: string): Column => actorId.slice("cards.".length) as Column;

/** confirmed values are kept only while their item has a toggle out */
function pruneConfirmed(confirmed: Confirmed, ops: Op[]): Confirmed {
  const out: Confirmed = {};
  for (const op of ops) {
    if (op.kind !== "toggle") continue;
    const key = itemKey(op.cardId, op.itemId);
    if (key in confirmed) out[key] = confirmed[key];
  }
  return out;
}

function mapBaseCard(cards: Columns, id: number, f: (c: Card) => Card): Columns {
  const next = {} as Columns;
  for (const c of COLUMNS) next[c] = cards[c].map(card => (card.id === id ? f(card) : card));
  return next;
}

/** Settle a pending write with the server's answer. */
function settle(ctx: BoardContext, outcome: WriteOutcome): Partial<BoardContext> {
  const op = ctx.ops.find(o => o.opId === outcome.opId);
  if (!op) return {};
  const ops = ctx.ops.filter(o => o.opId !== op.opId);

  if (!outcome.ok) {
    const message = outcome.message;
    const confirmed = pruneConfirmed(ctx.confirmed, ops);
    switch (op.kind) {
      case "move": return { ops, confirmed, moveError: `move error: ${message}` };
      case "add": return { ops, confirmed, addError: `add error: ${message}` };
      case "rename": return { ops, confirmed, renameError: { cardId: op.id, message: `rename error: ${message}` } };
      case "archive": return { ops, confirmed, archiveError: `archive error: ${message}` };
      case "toggle":
      case "addItem": return { ops, confirmed, itemError: { cardId: op.cardId, message: `item error: ${message}` } };
    }
  }

  const result = outcome.result;
  let cards = ctx.cards;
  let checklist = ctx.checklist;
  let confirmed = ctx.confirmed;
  if (op.kind === "move" || op.kind === "archive") {
    cards = applyBoardOp(cards, op);
  } else if (op.kind === "add" && result.kind === "add") {
    const exists = COLUMNS.some(c => cards[c].some(card => card.id === result.id));
    if (!exists) cards = { ...cards, todo: [...cards.todo, { id: result.id, title: result.title, done: 0, total: 0 }] };
  } else if (op.kind === "rename" && result.kind === "rename") {
    cards = mapBaseCard(cards, op.id, c => ({ ...c, title: result.title }));
  } else if (op.kind === "toggle" && result.kind === "toggle") {
    const key = itemKey(op.cardId, op.itemId);
    const was = confirmed[key];
    if (was !== undefined && was !== result.done) {
      cards = mapBaseCard(cards, op.cardId, c => ({ ...c, done: c.done + (result.done ? 1 : -1) }));
    }
    confirmed = { ...confirmed, [key]: result.done };
    if (checklist && checklist.cardId === op.cardId) {
      checklist = { ...checklist, items: checklist.items.map(i => (i.id === op.itemId ? { ...i, done: result.done } : i)) };
    }
  } else if (op.kind === "addItem" && result.kind === "addItem") {
    cards = mapBaseCard(cards, op.cardId, c => ({ ...c, total: c.total + 1, done: c.done + (result.item.done ? 1 : 0) }));
    if (checklist && checklist.cardId === op.cardId && !checklist.items.some(i => i.id === result.item.id)) {
      checklist = { ...checklist, items: [...checklist.items, result.item] };
    }
  }
  return { ops, cards, checklist, confirmed: pruneConfirmed(confirmed, ops) };
}

/** the selected card's item as shown (pending toggles applied), if the server has confirmed it exists */
function currentItem(ctx: BoardContext, itemId: number): Item | undefined {
  if (ctx.selectedId === null || !ctx.checklist || ctx.checklist.cardId !== ctx.selectedId) return undefined;
  for (const s of shownChecklist(ctx.selectedId, ctx.checklist.items, ctx.ops)) {
    if (s.kind === "item" && s.item.id === itemId) return s.item;
  }
  return undefined;
}

/** Where a move button sends a card, as shown on the board; null when it has nowhere to go or is not allowed now. */
export function planMove(ctx: BoardContext, id: number, dir: Direction): { to: Column; index: number } | null {
  const board = shown(ctx);
  const at = findCard(board, id);
  if (!at || ctx.columns[at.column].status !== "ready") return null;
  const count = realCards(board[at.column]).length;
  if (dir === "up") return at.index > 0 ? { to: at.column, index: at.index - 1 } : null;
  if (dir === "down") return at.index < count - 1 ? { to: at.column, index: at.index + 1 } : null;
  const toIdx = COLUMNS.indexOf(at.column) + (dir === "left" ? -1 : 1);
  if (toIdx < 0 || toIdx >= COLUMNS.length) return null;
  const to = COLUMNS[toIdx];
  if (ctx.columns[to].status !== "ready") return null;
  const toCount = realCards(board[to]).length;
  if (to === "doing" && toCount >= WIP_LIMIT) return null;
  return { to, index: toCount };
}

/** Whether a move button exists at all for a card (it may still be disabled by planMove). */
export function hasSomewhereToGo(ctx: BoardContext, id: number, dir: Direction): boolean {
  const board = shown(ctx);
  const at = findCard(board, id);
  if (!at) return false;
  const count = realCards(board[at.column]).length;
  if (dir === "up") return at.index > 0;
  if (dir === "down") return at.index < count - 1;
  const toIdx = COLUMNS.indexOf(at.column) + (dir === "left" ? -1 : 1);
  return toIdx >= 0 && toIdx < COLUMNS.length;
}

const clearedDetail = {
  checklist: null,
  checklistError: null,
  titleDraft: "",
  itemDraft: "",
  renameError: null,
  itemError: null,
} satisfies Partial<BoardContext>;

export const boardMachine = setup({
  types: {
    context: {} as BoardContext,
    events: {} as BoardEvent,
  },
  actors: { fetchCards: fetchCardsLogic, fetchChecklist: fetchChecklistLogic, write: writeLogic },
  guards: {
    canSelect: ({ context, event }) =>
      event.type === "select" && event.id !== context.selectedId && findCard(shown(context), event.id) !== undefined,
  },
  actions: {
    select: assign(({ event }) => (event.type === "select" ? { selectedId: event.id, ...clearedDetail } : {})),
    /** show a write at once and send it to the server */
    write: enqueueActions(({ context, enqueue }, params: { op: NewOp; patch?: Partial<BoardContext> }) => {
      const op = { ...params.op, opId: context.nextOpId } as Op;
      enqueue.assign({ ops: [...context.ops, op], nextOpId: op.opId + 1, ...params.patch });
      enqueue.spawnChild("write", { id: `write.${op.opId}`, input: op });
    }),
    loadColumn: enqueueActions(({ context, enqueue }, params: { column: Column }) => {
      enqueue.assign({ columns: { ...context.columns, [params.column]: { status: "loading" } } });
      enqueue.spawnChild("fetchCards", { id: `cards.${params.column}`, input: { column: params.column } });
    }),
  },
}).createMachine({
  id: "board",
  context: {
    cards: { todo: [], doing: [], done: [] },
    columns: { todo: { status: "loading" }, doing: { status: "loading" }, done: { status: "loading" } },
    ops: [],
    nextOpId: 1,
    confirmed: {},
    selectedId: null,
    checklist: null,
    checklistError: null,
    newCardDraft: "",
    titleDraft: "",
    itemDraft: "",
    moveError: null,
    addError: null,
    archiveError: null,
    renameError: null,
    itemError: null,
  },
  entry: [
    { type: "loadColumn", params: { column: "todo" } },
    { type: "loadColumn", params: { column: "doing" } },
    { type: "loadColumn", params: { column: "done" } },
  ],
  on: {
    "xstate.done.actor.cards.*": {
      actions: assign(({ context, event }) => {
        const column = columnOf(event.actorId);
        return {
          cards: { ...context.cards, [column]: event.output },
          columns: { ...context.columns, [column]: { status: "ready" } },
        };
      }),
    },
    "xstate.error.actor.cards.*": {
      actions: assign(({ context, event }) => {
        const column = columnOf(event.actorId);
        return {
          cards: { ...context.cards, [column]: [] },
          columns: { ...context.columns, [column]: { status: "failed", message: errorMessage(event.error) } },
        };
      }),
    },
    retry: {
      guard: ({ context, event }) => context.columns[event.column].status === "failed",
      actions: { type: "loadColumn", params: ({ event }) => ({ column: event.column }) },
    },
    "xstate.done.actor.write.*": {
      actions: assign(({ context, event }) => settle(context, event.output)),
    },
    "newCard.change": { actions: assign({ newCardDraft: ({ event }) => event.value }) },
    "newCard.submit": {
      guard: ({ context }) => context.newCardDraft.trim() !== "" && context.columns.todo.status === "ready",
      actions: {
        type: "write",
        params: ({ context }) => ({
          op: { kind: "add", title: context.newCardDraft.trim() },
          patch: { newCardDraft: "", addError: null },
        }),
      },
    },
    move: {
      guard: ({ context, event }) => planMove(context, event.id, event.dir) !== null,
      actions: {
        type: "write",
        params: ({ context, event }) => {
          const plan = planMove(context, event.id, event.dir)!;
          return { op: { kind: "move", id: event.id, to: plan.to, index: plan.index }, patch: { moveError: null } };
        },
      },
    },
  },
  initial: "idle",
  states: {
    idle: {
      on: { select: { guard: "canSelect", target: "selected", actions: "select" } },
    },
    selected: {
      initial: "loading",
      on: {
        // selecting another card starts the detail afresh: its checklist load starts over and the old one is dropped
        select: { guard: "canSelect", target: "selected", reenter: true, actions: "select" },
        "title.change": { actions: assign({ titleDraft: ({ event }) => event.value }) },
        "item.change": { actions: assign({ itemDraft: ({ event }) => event.value }) },
        rename: {
          guard: ({ context }) => context.titleDraft.trim() !== "" && context.selectedId !== null,
          actions: {
            type: "write",
            params: ({ context }) => ({
              op: { kind: "rename", id: context.selectedId!, title: context.titleDraft.trim() },
              patch: { renameError: null },
            }),
          },
        },
        archive: {
          guard: ({ context }) => context.selectedId !== null,
          target: "idle",
          actions: {
            type: "write",
            params: ({ context }) => ({
              op: { kind: "archive", id: context.selectedId! },
              patch: { archiveError: null, selectedId: null, ...clearedDetail },
            }),
          },
        },
      },
      states: {
        loading: {
          invoke: {
            src: "fetchChecklist",
            input: ({ context }) => ({ cardId: context.selectedId! }),
            onDone: {
              target: "ready",
              actions: assign(({ context, event }) => ({
                checklist: { cardId: context.selectedId!, items: event.output },
              })),
            },
            onError: {
              target: "failed",
              actions: assign({ checklistError: ({ event }) => errorMessage(event.error) }),
            },
          },
        },
        failed: {
          on: { "checklist.retry": { target: "loading", actions: assign({ checklistError: null }) } },
        },
        ready: {
          on: {
            toggle: {
              guard: ({ context, event }) => currentItem(context, event.itemId) !== undefined,
              actions: [
                assign(({ context, event }) => {
                  const item = currentItem(context, event.itemId)!;
                  const key = itemKey(context.selectedId!, item.id);
                  return key in context.confirmed ? {} : { confirmed: { ...context.confirmed, [key]: item.done } };
                }),
                {
                  type: "write",
                  params: ({ context, event }) => {
                    const item = currentItem(context, event.itemId)!;
                    return {
                      op: { kind: "toggle", cardId: context.selectedId!, itemId: item.id, done: !item.done },
                      patch: { itemError: null },
                    };
                  },
                },
              ],
            },
            "item.submit": {
              guard: ({ context }) => context.itemDraft.trim() !== "",
              actions: {
                type: "write",
                params: ({ context }) => ({
                  op: { kind: "addItem", cardId: context.selectedId!, text: context.itemDraft.trim() },
                  patch: { itemDraft: "", itemError: null },
                }),
              },
            },
          },
        },
      },
    },
  },
});
