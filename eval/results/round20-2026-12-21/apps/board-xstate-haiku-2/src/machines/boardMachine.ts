import { assign, enqueueActions, setup, spawnChild } from "xstate";
import type { Card, Column } from "../api.js";
import type { Request } from "../server";
import { COLUMNS, WIP_LIMIT, errorMessage } from "./common";
import { checklistMachine, type CountsChanged, type ItemAccepted, type ItemDeclined, type ItemRollback, type WriteItem } from "./checklistMachine";
import { opMachine, type OpAccepted, type OpDeclined } from "./opMachine";

export type BoardCard = { key: string; id: number | null; title: string; done: number; total: number };
export type ColumnStatus = "loading" | "loaded" | "failed";
export type ColumnState = { status: ColumnStatus; cards: BoardCard[]; error: string | null };
export type Columns = Record<Column, ColumnState>;
export type Direction = "left" | "right" | "up" | "down";

/** what it takes to put the board back the way it was when the server declines a request */
type Undo =
  | { kind: "load"; column: Column }
  | { kind: "refresh"; column: Column }
  | { kind: "move"; cardId: number; from: Column; fromIndex: number }
  | { kind: "add"; key: string }
  | { kind: "rename"; cardId: number; previous: string }
  | { kind: "archive"; card: BoardCard; column: Column; index: number }
  | { kind: "item"; cardId: number; key: string; rollback: ItemRollback; prevDone: number; prevTotal: number };

type PendingOp = { request: Request; undo: Undo };

export type BoardContext = {
  columns: Columns;
  selectedId: number | null;
  titleDraft: string;
  newCardTitle: string;
  moveError: string | null;
  addError: string | null;
  renameError: string | null;
  archiveError: string | null;
  ops: Record<string, PendingOp>;
  seq: number;
};

type BoardEvent =
  | { type: "retry"; column: Column }
  | { type: "move"; cardId: number; direction: Direction }
  | { type: "typeNewCard"; title: string }
  | { type: "addCard" }
  | { type: "select"; cardId: number }
  | { type: "typeTitle"; title: string }
  | { type: "rename" }
  | { type: "archive" }
  | CountsChanged
  | WriteItem
  | OpAccepted
  | OpDeclined;

const toBoardCard = (card: Card): BoardCard => ({
  key: `c${card.id}`,
  id: card.id,
  title: card.title,
  done: card.done,
  total: card.total,
});

const without = <T,>(record: Record<string, T>, key: string): Record<string, T> => {
  const next = { ...record };
  delete next[key];
  return next;
};

function setColumn(columns: Columns, column: Column, patch: Partial<ColumnState>): Columns {
  return { ...columns, [column]: { ...columns[column], ...patch } };
}

export function findCard(columns: Columns, cardId: number) {
  for (const column of COLUMNS) {
    const index = columns[column].cards.findIndex((card) => card.id === cardId);
    if (index >= 0) return { column, index, card: columns[column].cards[index] };
  }
  return null;
}

function mapCards(columns: Columns, fn: (card: BoardCard) => BoardCard): Columns {
  const next = { ...columns };
  for (const column of COLUMNS) next[column] = { ...columns[column], cards: columns[column].cards.map(fn) };
  return next;
}

function removeCards(columns: Columns, predicate: (card: BoardCard) => boolean): Columns {
  const next = { ...columns };
  for (const column of COLUMNS) next[column] = { ...columns[column], cards: columns[column].cards.filter((card) => !predicate(card)) };
  return next;
}

function insertCard(columns: Columns, column: Column, index: number, card: BoardCard): Columns {
  const cards = columns[column].cards.filter((candidate) => candidate.key !== card.key);
  cards.splice(Math.min(Math.max(index, 0), cards.length), 0, card);
  return setColumn(columns, column, { cards });
}

function selectedFound(context: BoardContext) {
  return context.selectedId === null ? null : findCard(context.columns, context.selectedId);
}

/** Begins a pending write: its op id is the next sequence number, read back by the spawn that follows. */
function startOp(context: BoardContext, op: PendingOp): Pick<BoardContext, "seq" | "ops"> {
  const seq = context.seq + 1;
  return { seq, ops: { ...context.ops, [`op${seq}`]: op } };
}

export type MoveOption = { status: "hidden" } | { status: "blocked" } | { status: "ready"; columns: Columns; op: PendingOp };

/**
 * What a move button for this card does: hidden when there is nowhere to go, blocked when the target column is not
 * loaded or Doing is full, otherwise the optimistic board and the request to send.
 */
export function moveOption(columns: Columns, cardId: number, direction: Direction): MoveOption {
  const found = findCard(columns, cardId);
  if (!found) return { status: "hidden" };
  const { column, index, card } = found;
  const cards = columns[column].cards;
  const undo: Undo = { kind: "move", cardId, from: column, fromIndex: index };

  if (direction === "up" || direction === "down") {
    const to = direction === "up" ? index - 1 : index + 1;
    if (to < 0 || to >= cards.length) return { status: "hidden" };
    const reordered = cards.filter((candidate) => candidate.key !== card.key);
    reordered.splice(to, 0, card);
    return {
      status: "ready",
      columns: setColumn(columns, column, { cards: reordered }),
      op: { request: { name: "moveCard", id: cardId, column, index: to }, undo },
    };
  }

  const position = COLUMNS.indexOf(column) + (direction === "right" ? 1 : -1);
  if (position < 0 || position >= COLUMNS.length) return { status: "hidden" };
  const target = COLUMNS[position];
  if (columns[target].status !== "loaded" || (target === "doing" && columns.doing.cards.length >= WIP_LIMIT)) {
    return { status: "blocked" };
  }
  const moved = setColumn(setColumn(columns, column, { cards: cards.filter((candidate) => candidate.key !== card.key) }), target, {
    cards: [...columns[target].cards, card],
  });
  return {
    status: "ready",
    columns: moved,
    op: { request: { name: "moveCard", id: cardId, column: target, index: columns[target].cards.length }, undo },
  };
}

function acceptOp(context: BoardContext, event: OpAccepted): Partial<BoardContext> {
  const op = context.ops[event.opId];
  if (!op) return {};
  const ops = without(context.ops, event.opId);
  switch (op.undo.kind) {
    case "load":
      return {
        ops,
        columns: setColumn(context.columns, op.undo.column, {
          status: "loaded",
          cards: (event.output as Card[]).map(toBoardCard),
          error: null,
        }),
      };
    case "add": {
      const created = event.output as { id: number; title: string };
      const pendingKey = op.undo.key;
      return {
        ops,
        columns: mapCards(context.columns, (card) =>
          card.key === pendingKey ? { key: `c${created.id}`, id: created.id, title: created.title, done: 0, total: 0 } : card,
        ),
      };
    }
    case "refresh": {
      // a silent re-read of a column: only applied when no write of this board is still out
      const writesOut = Object.values(ops).some((pending) => pending.undo.kind !== "refresh" && pending.undo.kind !== "load");
      if (writesOut || context.columns[op.undo.column].status !== "loaded") return { ops };
      return {
        ops,
        columns: setColumn(context.columns, op.undo.column, { cards: (event.output as Card[]).map(toBoardCard) }),
      };
    }
    default:
      return { ops };
  }
}

function declineOp(context: BoardContext, event: OpDeclined): Partial<BoardContext> {
  const op = context.ops[event.opId];
  if (!op) return {};
  const ops = without(context.ops, event.opId);
  const message = event.message;
  const undo = op.undo;
  switch (undo.kind) {
    case "load":
      return { ops, columns: setColumn(context.columns, undo.column, { status: "failed", cards: [], error: message }) };
    case "refresh":
      return { ops };
    case "move": {
      const found = findCard(context.columns, undo.cardId);
      const columns = found ? insertCard(removeCards(context.columns, (card) => card.id === undo.cardId), undo.from, undo.fromIndex, found.card) : context.columns;
      return { ops, columns, moveError: `move error: ${message}` };
    }
    case "add":
      return { ops, columns: removeCards(context.columns, (card) => card.key === undo.key), addError: `add error: ${message}` };
    case "rename":
      return {
        ops,
        columns: mapCards(context.columns, (card) => (card.id === undo.cardId ? { ...card, title: undo.previous } : card)),
        // a decline that arrives after another card was selected does not show on that card
        renameError: context.selectedId === undo.cardId ? `rename error: ${message}` : context.renameError,
      };
    case "item":
      return {
        ops,
        columns: mapCards(context.columns, (card) =>
          card.id === undo.cardId ? { ...card, done: undo.prevDone, total: undo.prevTotal } : card,
        ),
      };
    case "archive":
      return {
        ops,
        columns: insertCard(context.columns, undo.column, undo.index, undo.card),
        archiveError: `archive error: ${message}`,
      };
  }
}

export const boardMachine = setup({
  types: {
    context: {} as BoardContext,
    events: {} as BoardEvent,
  },
  actors: {
    op: opMachine,
    checklist: checklistMachine,
  },
}).createMachine({
  id: "board",
  context: {
    columns: {
      todo: { status: "loading", cards: [], error: null },
      doing: { status: "loading", cards: [], error: null },
      done: { status: "loading", cards: [], error: null },
    },
    selectedId: null,
    titleDraft: "",
    newCardTitle: "",
    moveError: null,
    addError: null,
    renameError: null,
    archiveError: null,
    ops: Object.fromEntries(
      COLUMNS.map((column) => [`load-${column}`, { request: { name: "fetchCards", column }, undo: { kind: "load", column } } as PendingOp]),
    ),
    seq: 0,
  },
  // the columns load as three requests, asked when the page opens
  entry: COLUMNS.map((column) =>
    spawnChild("op", {
      id: `load-${column}`,
      input: { opId: `load-${column}`, request: { name: "fetchCards", column } },
    }),
  ),
  initial: "none",
  on: {
    retry: {
      guard: ({ context, event }) => context.columns[event.column].status === "failed",
      actions: [
        assign(({ context, event }) => ({
          columns: setColumn(context.columns, event.column, { status: "loading", cards: [], error: null }),
          ...startOp(context, { request: { name: "fetchCards", column: event.column }, undo: { kind: "load", column: event.column } }),
        })),
        spawnChild("op", { id: ({ context }) => `op${context.seq}`, input: ({ context }) => ({ opId: `op${context.seq}`, request: context.ops[`op${context.seq}`].request }) }),
      ],
    },
    move: {
      guard: ({ context, event }) => moveOption(context.columns, event.cardId, event.direction).status === "ready",
      actions: [
        assign(({ context, event }) => {
          const option = moveOption(context.columns, event.cardId, event.direction);
          if (option.status !== "ready") return {};
          return { columns: option.columns, moveError: null, ...startOp(context, option.op) };
        }),
        spawnChild("op", { id: ({ context }) => `op${context.seq}`, input: ({ context }) => ({ opId: `op${context.seq}`, request: context.ops[`op${context.seq}`].request }) }),
      ],
    },
    typeNewCard: { actions: assign({ newCardTitle: ({ event }) => event.title }) },
    addCard: {
      guard: ({ context }) => context.newCardTitle.trim() !== "" && context.columns.todo.status === "loaded",
      actions: [
        assign(({ context }) => {
          const title = context.newCardTitle.trim();
          const opId = `op${context.seq + 1}`;
          return {
            columns: setColumn(context.columns, "todo", {
              cards: [...context.columns.todo.cards, { key: opId, id: null, title, done: 0, total: 0 }],
            }),
            newCardTitle: "",
            addError: null,
            ...startOp(context, { request: { name: "addCard", column: "todo", title }, undo: { kind: "add", key: opId } }),
          };
        }),
        spawnChild("op", { id: ({ context }) => `op${context.seq}`, input: ({ context }) => ({ opId: `op${context.seq}`, request: context.ops[`op${context.seq}`].request }) }),
      ],
    },
    typeTitle: { actions: assign({ titleDraft: ({ event }) => event.title }) },
    rename: {
      guard: ({ context }) => context.titleDraft.trim() !== "" && selectedFound(context) !== null,
      actions: [
        assign(({ context }) => {
          const found = selectedFound(context);
          if (!found || found.card.id === null) return {};
          const title = context.titleDraft.trim();
          const cardId = found.card.id;
          return {
            columns: mapCards(context.columns, (card) => (card.id === cardId ? { ...card, title } : card)),
            renameError: null,
            ...startOp(context, { request: { name: "renameCard", id: cardId, title }, undo: { kind: "rename", cardId, previous: found.card.title } }),
          };
        }),
        spawnChild("op", { id: ({ context }) => `op${context.seq}`, input: ({ context }) => ({ opId: `op${context.seq}`, request: context.ops[`op${context.seq}`].request }) }),
      ],
    },
    countsChanged: {
      actions: assign(({ context, event }) => ({
        columns: mapCards(context.columns, (card) => (card.id === event.cardId ? { ...card, done: event.done, total: event.total } : card)),
      })),
    },
    opAccepted: {
      actions: [
        enqueueActions(({ context, event, enqueue }) => {
          const op = context.ops[event.opId];
          if (op?.undo.kind === "item" && context.selectedId === op.undo.cardId) {
            const accepted: ItemAccepted = { type: "itemAccepted", key: op.undo.key, output: event.output };
            enqueue.sendTo("checklist", accepted);
          }
        }),
        assign(({ context, event }) => acceptOp(context, event)),
      ],
    },
    writeItem: {
      guard: ({ context, event }) => findCard(context.columns, event.cardId) !== null,
      actions: [
        assign(({ context, event }) => {
          const found = findCard(context.columns, event.cardId);
          if (!found) return {};
          const seq = context.seq + 1;
          return {
            seq,
            columns: mapCards(context.columns, (card) =>
              card.id === event.cardId ? { ...card, done: event.counts.done, total: event.counts.total } : card,
            ),
            ops: {
              ...context.ops,
              [`op${seq}`]: {
                request: event.request,
                undo: {
                  kind: "item",
                  cardId: event.cardId,
                  key: event.key,
                  rollback: event.rollback,
                  prevDone: found.card.done,
                  prevTotal: found.card.total,
                },
              },
            },
          };
        }),
        spawnChild("op", {
          id: ({ context }) => `op${context.seq}`,
          input: ({ context }) => ({ opId: `op${context.seq}`, request: context.ops[`op${context.seq}`].request }),
        }),
      ],
    },
    opDeclined: [
      // an item write the server declined: the card's count goes back, and the checklist (if shown) takes its row back
      {
        guard: ({ context, event }) => context.ops[event.opId]?.undo.kind === "item",
        actions: [
          enqueueActions(({ context, event, enqueue }) => {
            const op = context.ops[event.opId];
            if (op?.undo.kind === "item" && context.selectedId === op.undo.cardId) {
              const declined: ItemDeclined = {
                type: "itemDeclined",
                key: op.undo.key,
                rollback: op.undo.rollback,
                message: event.message,
              };
              enqueue.sendTo("checklist", declined);
            }
          }),
          assign(({ context, event }) => declineOp(context, event)),
        ],
      },
      // a silent re-read that the server declined: nothing on the board changes
      {
        guard: ({ context, event }) => context.ops[event.opId]?.undo.kind === "refresh",
        actions: assign(({ context, event }) => ({ ops: without(context.ops, event.opId) })),
      },
      // a column that would not load: it shows its error and can be retried
      {
        guard: ({ context, event }) => context.ops[event.opId]?.undo.kind === "load",
        actions: assign(({ context, event }) => declineOp(context, event)),
      },
      // a write the server declined: put it back, then re-read the columns so the board matches the server
      {
        actions: [
          assign(({ context, event }) => declineOp(context, event)),
          enqueueActions(({ context, event, enqueue }) => {
            for (const column of COLUMNS) {
              if (context.columns[column].status !== "loaded") continue;
              const opId = `refresh-${event.opId}-${column}`;
              enqueue.assign(({ context: current }) => ({
                ops: { ...current.ops, [opId]: { request: { name: "fetchCards", column }, undo: { kind: "refresh", column } } },
              }));
              enqueue.spawnChild("op", { id: opId, input: { opId, request: { name: "fetchCards", column } } });
            }
          }),
        ],
      },
    ],
  },
  states: {
    none: {
      on: {
        select: {
          target: "selected",
          actions: assign(({ event }) => ({ selectedId: event.cardId, titleDraft: "", renameError: null })),
        },
      },
    },
    selected: {
      invoke: {
        id: "checklist",
        src: "checklist",
        input: ({ context }) => ({ cardId: context.selectedId as number }),
      },
      on: {
        select: {
          target: "selected",
          reenter: true,
          actions: assign(({ event }) => ({ selectedId: event.cardId, titleDraft: "", renameError: null })),
        },
        archive: {
          guard: ({ context }) => selectedFound(context) !== null,
          target: "none",
          actions: [
            assign(({ context }) => {
              const found = selectedFound(context);
              if (!found || found.card.id === null) return {};
              return {
                columns: removeCards(context.columns, (card) => card.id === found.card.id),
                selectedId: null,
                archiveError: null,
                ...startOp(context, {
                  request: { name: "archiveCard", id: found.card.id },
                  undo: { kind: "archive", card: found.card, column: found.column, index: found.index },
                }),
              };
            }),
            spawnChild("op", { id: ({ context }) => `op${context.seq}`, input: ({ context }) => ({ opId: `op${context.seq}`, request: context.ops[`op${context.seq}`].request }) }),
          ],
        },
      },
    },
  },
});
