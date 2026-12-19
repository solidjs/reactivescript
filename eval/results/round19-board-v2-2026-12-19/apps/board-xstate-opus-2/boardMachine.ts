import { assertEvent, assign, enqueueActions, fromPromise, setup } from "xstate";
import * as api from "./api.js";
import type { Card, Column, Item } from "./api.js";
import {
  applyAccepted,
  planMove,
  setColumn,
  shownChecklist,
  syncCounts,
  type BoardOp,
  type Checklist,
  type ColumnData,
  type Columns,
  type Direction,
} from "./board-model";
import { errorMessage, writeId, writeMachine, type WriteEvent } from "./writes";

export type BoardContext = {
  columns: Columns;
  /** writes sent and not answered yet, oldest first */
  ops: BoardOp[];
  nextOpId: number;
  selectedId: number | null;
  checklist: Checklist | null;
  checklistError: string | null;
  newCardTitle: string;
  titleDraft: string;
  itemDraft: string;
  moveError: string | null;
  addError: string | null;
  archiveError: string | null;
  renameError: string | null;
  itemError: string | null;
};

export type BoardEvent =
  | { type: "column.retry"; column: Column }
  | { type: "card.select"; cardId: number }
  | { type: "card.move"; cardId: number; direction: Direction }
  | { type: "newCard.change"; value: string }
  | { type: "card.add" }
  | { type: "title.change"; value: string }
  | { type: "card.rename" }
  | { type: "card.archive" }
  | { type: "itemText.change"; value: string }
  | { type: "item.add" }
  | { type: "item.toggle"; itemId: number }
  | WriteEvent;

const loadingColumn: ColumnData = { status: "loading", cards: [], error: null };

export const boardMachine = setup({
  types: {
    context: {} as BoardContext,
    events: {} as BoardEvent,
  },
  actors: {
    fetchCards: fromPromise<Card[], Column>(({ input }) => api.fetchCards(input)),
    fetchChecklist: fromPromise<Item[], number>(({ input }) => api.fetchChecklist(input)),
    write: writeMachine,
  },
  actions: {
    columnLoading: assign(({ context }, params: { column: Column }) => ({
      columns: setColumn(context.columns, params.column, loadingColumn),
    })),
    columnLoaded: assign(({ context }, params: { column: Column; cards: Card[] }) => ({
      columns: setColumn(context.columns, params.column, { status: "ready", cards: params.cards, error: null }),
    })),
    columnFailed: assign(({ context }, params: { column: Column; error: unknown }) => ({
      columns: setColumn(context.columns, params.column, { status: "error", cards: [], error: errorMessage(params.error) }),
    })),
  },
  guards: {
    isColumn: ({ event }, params: { column: Column }) => event.type === "column.retry" && event.column === params.column,
  },
}).createMachine({
  id: "board",
  type: "parallel",
  context: {
    columns: { todo: loadingColumn, doing: loadingColumn, done: loadingColumn },
    ops: [],
    nextOpId: 1,
    selectedId: null,
    checklist: null,
    checklistError: null,
    newCardTitle: "",
    titleDraft: "",
    itemDraft: "",
    moveError: null,
    addError: null,
    archiveError: null,
    renameError: null,
    itemError: null,
  },
  on: {
    "newCard.change": { actions: assign({ newCardTitle: ({ event }) => event.value }) },
    "title.change": { actions: assign({ titleDraft: ({ event }) => event.value }) },
    "itemText.change": { actions: assign({ itemDraft: ({ event }) => event.value }) },

    "card.move": {
      actions: enqueueActions(({ context, event, enqueue }) => {
        assertEvent(event, "card.move");
        const to = planMove(context, event.cardId, event.direction);
        if (!to) return;
        const op: BoardOp = { opId: context.nextOpId, kind: "move", cardId: event.cardId, column: to.column, index: to.index };
        enqueue.assign({ ops: [...context.ops, op], nextOpId: op.opId + 1, moveError: null });
        enqueue.spawnChild("write", { id: writeId(op.opId), input: { opId: op.opId, request: op } });
      }),
    },

    "card.add": {
      actions: enqueueActions(({ context, enqueue }) => {
        const title = context.newCardTitle.trim();
        if (!title) return;
        const op: BoardOp = { opId: context.nextOpId, kind: "addCard", column: "todo", title };
        enqueue.assign({ ops: [...context.ops, op], nextOpId: op.opId + 1, newCardTitle: "", addError: null });
        enqueue.spawnChild("write", { id: writeId(op.opId), input: { opId: op.opId, request: op } });
      }),
    },

    "card.rename": {
      actions: enqueueActions(({ context, enqueue }) => {
        const title = context.titleDraft.trim();
        if (context.selectedId === null || !title) return;
        const op: BoardOp = { opId: context.nextOpId, kind: "rename", cardId: context.selectedId, title };
        enqueue.assign({ ops: [...context.ops, op], nextOpId: op.opId + 1, titleDraft: "", renameError: null });
        enqueue.spawnChild("write", { id: writeId(op.opId), input: { opId: op.opId, request: op } });
      }),
    },

    "item.toggle": {
      actions: enqueueActions(({ context, event, enqueue }) => {
        assertEvent(event, "item.toggle");
        const cardId = context.selectedId;
        const item = shownChecklist(context)?.find(i => i.id === event.itemId);
        if (cardId === null || !item) return;
        const op: BoardOp = { opId: context.nextOpId, kind: "toggle", cardId, itemId: event.itemId, done: !item.done, prev: item.done };
        enqueue.assign({ ops: [...context.ops, op], nextOpId: op.opId + 1, itemError: null });
        enqueue.spawnChild("write", { id: writeId(op.opId), input: { opId: op.opId, request: op } });
      }),
    },

    "item.add": {
      actions: enqueueActions(({ context, enqueue }) => {
        const cardId = context.selectedId;
        const text = context.itemDraft.trim();
        if (cardId === null || !text || !shownChecklist(context)) return;
        const op: BoardOp = { opId: context.nextOpId, kind: "addItem", cardId, text };
        enqueue.assign({ ops: [...context.ops, op], nextOpId: op.opId + 1, itemDraft: "", itemError: null });
        enqueue.spawnChild("write", { id: writeId(op.opId), input: { opId: op.opId, request: op } });
      }),
    },

    "write.accepted": {
      actions: assign(({ context, event }) => applyAccepted(context, event.opId, event.result)),
    },

    "write.declined": {
      actions: assign(({ context, event }) => {
        const op = context.ops.find(o => o.opId === event.opId);
        const ops = context.ops.filter(o => o.opId !== event.opId);
        if (!op) return { ops };
        switch (op.kind) {
          case "move":
            return { ops, moveError: event.message };
          case "addCard":
            return { ops, addError: event.message };
          case "archive":
            return { ops, archiveError: event.message };
          case "rename":
            return op.cardId === context.selectedId ? { ops, renameError: event.message } : { ops };
          case "toggle":
          case "addItem":
            return op.cardId === context.selectedId ? { ops, itemError: event.message } : { ops };
        }
      }),
    },
  },
  states: {
    todo: {
      initial: "loading",
      states: {
        loading: {
          entry: { type: "columnLoading", params: { column: "todo" } },
          invoke: {
            src: "fetchCards",
            input: "todo",
            onDone: { target: "ready", actions: { type: "columnLoaded", params: ({ event }) => ({ column: "todo", cards: event.output }) } },
            onError: { target: "failed", actions: { type: "columnFailed", params: ({ event }) => ({ column: "todo", error: event.error }) } },
          },
        },
        failed: { on: { "column.retry": { guard: { type: "isColumn", params: { column: "todo" } }, target: "loading" } } },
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
            input: "doing",
            onDone: { target: "ready", actions: { type: "columnLoaded", params: ({ event }) => ({ column: "doing", cards: event.output }) } },
            onError: { target: "failed", actions: { type: "columnFailed", params: ({ event }) => ({ column: "doing", error: event.error }) } },
          },
        },
        failed: { on: { "column.retry": { guard: { type: "isColumn", params: { column: "doing" } }, target: "loading" } } },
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
            input: "done",
            onDone: { target: "ready", actions: { type: "columnLoaded", params: ({ event }) => ({ column: "done", cards: event.output }) } },
            onError: { target: "failed", actions: { type: "columnFailed", params: ({ event }) => ({ column: "done", error: event.error }) } },
          },
        },
        failed: { on: { "column.retry": { guard: { type: "isColumn", params: { column: "done" } }, target: "loading" } } },
        ready: {},
      },
    },

    /** The detail: which card is selected and its checklist. */
    detail: {
      initial: "none",
      on: {
        "card.select": {
          guard: ({ context, event }) => event.cardId !== context.selectedId,
          target: ".loading",
          actions: assign(({ event }) => ({
            selectedId: event.cardId,
            checklist: null,
            checklistError: null,
            titleDraft: "",
            itemDraft: "",
            renameError: null,
            itemError: null,
          })),
        },
        "card.archive": {
          target: ".none",
          actions: enqueueActions(({ context, enqueue }) => {
            const cardId = context.selectedId;
            if (cardId === null) return;
            const op: BoardOp = { opId: context.nextOpId, kind: "archive", cardId };
            enqueue.assign({
              ops: [...context.ops, op],
              nextOpId: op.opId + 1,
              archiveError: null,
              selectedId: null,
              checklist: null,
              checklistError: null,
              titleDraft: "",
              itemDraft: "",
              renameError: null,
              itemError: null,
            });
            enqueue.spawnChild("write", { id: writeId(op.opId), input: { opId: op.opId, request: op } });
          }),
        },
      },
      states: {
        none: {},
        loading: {
          invoke: {
            src: "fetchChecklist",
            input: ({ context }) => context.selectedId ?? -1,
            onDone: {
              target: "ready",
              actions: assign(({ context, event }) => {
                if (context.selectedId === null) return {};
                const checklist: Checklist = { cardId: context.selectedId, items: event.output };
                return { checklist, columns: syncCounts(context.columns, checklist) };
              }),
            },
            onError: { target: "failed", actions: assign({ checklistError: ({ event }) => errorMessage(event.error) }) },
          },
        },
        failed: {},
        ready: {},
      },
    },
  },
});
