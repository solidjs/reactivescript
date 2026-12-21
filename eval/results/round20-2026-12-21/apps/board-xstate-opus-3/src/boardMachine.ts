import { assign, enqueueActions, fromPromise, setup } from "xstate";
import * as api from "./api.js";
import type { Card, Column, Item } from "./api";
import { requestMachine, messageOf, type RequestEvent } from "./request";
import {
  COLUMNS,
  WIP_LIMIT,
  drop,
  fold,
  locate,
  shownColumns,
  shownItems,
  type BoardOp,
  type Columns,
  type QueuedOp,
  type ShownItem,
} from "./boardModel";

export type Direction = "left" | "right" | "up" | "down";

type ErrorFor = { cardId: number; message: string } | null;

export type BoardContext = {
  base: Columns;
  columnErrors: Record<Column, string | null>;
  ops: QueuedOp[];
  nextOpId: number;
  nextTempId: number;
  selectedId: number | null;
  checklist: { cardId: number; items: ShownItem[] } | null;
  checklistError: string | null;
  newCard: string;
  titleDraft: string;
  itemDraft: string;
  moveError: string | null;
  addError: string | null;
  archiveError: string | null;
  renameError: ErrorFor;
  itemError: ErrorFor;
};

export type BoardEvent =
  | { type: "retry"; column: Column }
  | { type: "move"; id: number; direction: Direction }
  | { type: "newCard.change"; value: string }
  | { type: "card.add" }
  | { type: "select"; id: number }
  | { type: "title.change"; value: string }
  | { type: "rename" }
  | { type: "archive" }
  | { type: "checklist.retry" }
  | { type: "toggle"; itemId: number }
  | { type: "item.change"; value: string }
  | { type: "item.add" }
  | RequestEvent;

const toShown = (cards: Card[]) => cards.map(c => ({ ...c, adding: false }));

/** Where a move button sends a card, from the board as shown; null when it has nowhere to go. */
export function moveTarget(columns: Columns, id: number, direction: Direction): { column: Column; index: number } | null {
  const at = locate(columns, id);
  if (!at) return null;
  const c = COLUMNS.indexOf(at.column);
  const own = columns[at.column]!;
  switch (direction) {
    case "up":
      return at.index > 0 ? { column: at.column, index: at.index - 1 } : null;
    case "down":
      return at.index < own.length - 1 ? { column: at.column, index: at.index + 1 } : null;
    case "left":
    case "right": {
      const column = COLUMNS[c + (direction === "left" ? -1 : 1)];
      if (!column) return null;
      const target = columns[column];
      if (!target) return null;
      if (column === "doing" && target.length >= WIP_LIMIT) return null;
      return { column, index: target.length };
    }
  }
}

function request(op: BoardOp): () => Promise<unknown> {
  switch (op.kind) {
    case "move":
      return () => api.moveCard(op.id, op.column, op.index);
    case "add":
      return () => api.addCard("todo", op.title);
    case "rename":
      return () => api.renameCard(op.id, op.title);
    case "archive":
      return () => api.archiveCard(op.id);
    case "toggle":
      return () => api.toggleItem(op.cardId, op.itemId, op.done);
    case "addItem":
      return () => api.addItem(op.cardId, op.text);
  }
}

const isRealCard = (context: BoardContext, id: number) => {
  const at = locate(shownColumns(context.base, context.ops), id);
  return !!at && id > 0;
};

export const boardMachine = setup({
  types: {
    context: {} as BoardContext,
    events: {} as BoardEvent,
  },
  actors: {
    fetchCards: fromPromise<Card[], Column>(({ input }) => api.fetchCards(input)),
    fetchChecklist: fromPromise<Item[], number>(({ input }) => api.fetchChecklist(input)),
    request: requestMachine,
  },
  actions: {
    /** Queue a write, show it at once and send it to the server. */
    queue: enqueueActions(({ context, enqueue }, op: BoardOp) => {
      const opId = context.nextOpId;
      enqueue.assign({
        ops: [...context.ops, { ...op, opId, accepted: false }],
        nextOpId: opId + 1,
      });
      enqueue.spawnChild("request", { id: `request-${opId}`, input: { opId, send: request(op) } });
    }),
    accepted: assign(({ context, event }) => {
      if (event.type !== "request.ok") return {};
      const ops = context.ops.map(op => (op.opId === event.opId ? { ...op, accepted: true, output: event.output } : op));
      return fold(context.base, context.checklist, ops);
    }),
    declined: assign(({ context, event }) => {
      if (event.type !== "request.failed") return {};
      const op = context.ops.find(o => o.opId === event.opId);
      if (!op) return {};
      const ops = drop(context.ops, event.opId);
      const folded = fold(context.base, context.checklist, ops);
      const message = event.message;
      switch (op.kind) {
        case "move":
          return { ...folded, moveError: message };
        case "add":
          return { ...folded, addError: message };
        case "archive":
          return { ...folded, archiveError: message };
        case "rename":
          return { ...folded, renameError: context.selectedId === op.id ? { cardId: op.id, message } : context.renameError };
        case "toggle":
        case "addItem":
          return { ...folded, itemError: context.selectedId === op.cardId ? { cardId: op.cardId, message } : context.itemError };
      }
    }),
  },
  guards: {
    canSelect: ({ context, event }) => event.type === "select" && event.id !== context.selectedId && isRealCard(context, event.id),
  },
}).createMachine({
  id: "board",
  type: "parallel",
  context: {
    base: { todo: null, doing: null, done: null },
    columnErrors: { todo: null, doing: null, done: null },
    ops: [],
    nextOpId: 1,
    nextTempId: -1,
    selectedId: null,
    checklist: null,
    checklistError: null,
    newCard: "",
    titleDraft: "",
    itemDraft: "",
    moveError: null,
    addError: null,
    archiveError: null,
    renameError: null,
    itemError: null,
  },
  on: {
    "request.ok": { actions: "accepted" },
    "request.failed": { actions: "declined" },
    move: {
      actions: enqueueActions(({ context, event, enqueue }) => {
        const to = moveTarget(shownColumns(context.base, context.ops), event.id, event.direction);
        if (!to || event.id < 0) return;
        enqueue.assign({ moveError: null });
        enqueue({ type: "queue", params: { kind: "move", id: event.id, column: to.column, index: to.index } });
      }),
    },
    "newCard.change": { actions: assign({ newCard: ({ event }) => event.value }) },
    "card.add": {
      guard: ({ context }) => context.newCard.trim() !== "" && context.base.todo !== null,
      actions: enqueueActions(({ context, enqueue }) => {
        enqueue.assign({ addError: null, newCard: "", nextTempId: context.nextTempId - 1 });
        enqueue({ type: "queue", params: { kind: "add", tempId: context.nextTempId, title: context.newCard.trim() } });
      }),
    },
  },
  states: {
    todo: {
      initial: "loading",
      states: {
        loading: {
          invoke: {
            src: "fetchCards",
            input: "todo",
            onDone: { target: "loaded", actions: assign({ base: ({ context, event }) => ({ ...context.base, todo: toShown(event.output) }) }) },
            onError: { target: "failed", actions: assign({ columnErrors: ({ context, event }) => ({ ...context.columnErrors, todo: messageOf(event.error) }) }) },
          },
        },
        loaded: {},
        failed: {
          on: {
            retry: {
              guard: ({ event }) => event.column === "todo",
              target: "loading",
              actions: assign({ columnErrors: ({ context }) => ({ ...context.columnErrors, todo: null }) }),
            },
          },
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
            onDone: { target: "loaded", actions: assign({ base: ({ context, event }) => ({ ...context.base, doing: toShown(event.output) }) }) },
            onError: { target: "failed", actions: assign({ columnErrors: ({ context, event }) => ({ ...context.columnErrors, doing: messageOf(event.error) }) }) },
          },
        },
        loaded: {},
        failed: {
          on: {
            retry: {
              guard: ({ event }) => event.column === "doing",
              target: "loading",
              actions: assign({ columnErrors: ({ context }) => ({ ...context.columnErrors, doing: null }) }),
            },
          },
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
            onDone: { target: "loaded", actions: assign({ base: ({ context, event }) => ({ ...context.base, done: toShown(event.output) }) }) },
            onError: { target: "failed", actions: assign({ columnErrors: ({ context, event }) => ({ ...context.columnErrors, done: messageOf(event.error) }) }) },
          },
        },
        loaded: {},
        failed: {
          on: {
            retry: {
              guard: ({ event }) => event.column === "done",
              target: "loading",
              actions: assign({ columnErrors: ({ context }) => ({ ...context.columnErrors, done: null }) }),
            },
          },
        },
      },
    },
    detail: {
      initial: "none",
      on: {
        select: {
          guard: "canSelect",
          target: ".selected",
          reenter: true,
          actions: assign({
            selectedId: ({ event }) => event.id,
            checklist: null,
            checklistError: null,
            titleDraft: "",
            itemDraft: "",
            renameError: null,
            itemError: null,
          }),
        },
      },
      states: {
        none: {},
        selected: {
          initial: "loading",
          on: {
            "title.change": { actions: assign({ titleDraft: ({ event }) => event.value }) },
            "item.change": { actions: assign({ itemDraft: ({ event }) => event.value }) },
            rename: {
              guard: ({ context }) => context.titleDraft.trim() !== "" && context.selectedId !== null,
              actions: enqueueActions(({ context, enqueue }) => {
                enqueue.assign({ renameError: null, titleDraft: "" });
                enqueue({ type: "queue", params: { kind: "rename", id: context.selectedId!, title: context.titleDraft.trim() } });
              }),
            },
            archive: {
              guard: ({ context }) => context.selectedId !== null,
              target: "none",
              actions: enqueueActions(({ context, enqueue }) => {
                enqueue.assign({
                  archiveError: null,
                  selectedId: null,
                  checklist: null,
                  checklistError: null,
                  titleDraft: "",
                  itemDraft: "",
                  renameError: null,
                  itemError: null,
                });
                enqueue({ type: "queue", params: { kind: "archive", id: context.selectedId! } });
              }),
            },
            "item.add": {
              guard: ({ context }) => context.itemDraft.trim() !== "" && context.selectedId !== null,
              actions: enqueueActions(({ context, enqueue }) => {
                enqueue.assign({ itemError: null, itemDraft: "", nextTempId: context.nextTempId - 1 });
                enqueue({ type: "queue", params: { kind: "addItem", cardId: context.selectedId!, tempId: context.nextTempId, text: context.itemDraft.trim() } });
              }),
            },
          },
          states: {
            loading: {
              invoke: {
                src: "fetchChecklist",
                input: ({ context }) => context.selectedId!,
                onDone: {
                  target: "loaded",
                  actions: assign({
                    checklist: ({ context, event }) => ({ cardId: context.selectedId!, items: event.output.map(i => ({ ...i, adding: false })) }),
                  }),
                },
                onError: { target: "failed", actions: assign({ checklistError: ({ event }) => messageOf(event.error) }) },
              },
            },
            loaded: {
              on: {
                toggle: {
                  actions: enqueueActions(({ context, event, enqueue }) => {
                    const cardId = context.selectedId;
                    if (cardId === null || !context.checklist) return;
                    const item = shownItems(context.checklist.items, cardId, context.ops).find(i => i.id === event.itemId);
                    if (!item || item.adding) return;
                    enqueue.assign({ itemError: null });
                    enqueue({ type: "queue", params: { kind: "toggle", cardId, itemId: item.id, done: !item.done, prev: item.done } });
                  }),
                },
              },
            },
            failed: {
              on: {
                "checklist.retry": { target: "loading", actions: assign({ checklistError: null }) },
              },
            },
          },
        },
      },
    },
  },
});
