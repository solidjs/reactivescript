import { assign, enqueueActions, fromCallback, fromPromise, setup, stopChild, type EventObject } from "xstate";
import * as api from "./api";
import type { Card, Column, Item } from "./api";
import {
  boardView,
  checklistView,
  commit,
  errorMessage,
  findCard,
  mergeFetchedList,
  planMove,
  type Cards,
  type Direction,
  type Lists,
  type Op,
  type OpResult,
} from "./boardModel";

type ScopedError = { cardId: number; message: string } | null;

export type BoardContext = {
  cards: Cards;
  columnErrors: Record<Column, string>;
  ops: Op[];
  seq: number;
  selected: number | null;
  lists: Lists;
  checklistError: string;
  newCard: string;
  titleInput: string;
  itemInput: string;
  moveError: string | null;
  addError: string | null;
  archiveError: string | null;
  renameError: ScopedError;
  itemError: ScopedError;
};

type WriteDone = { type: "write.done"; opId: number; result: OpResult };
type WriteFailed = { type: "write.failed"; opId: number; message: string };

export type BoardEvent =
  | { type: "retry.todo" }
  | { type: "retry.doing" }
  | { type: "retry.done" }
  | { type: "select"; id: number }
  | { type: "move"; id: number; dir: Direction }
  | { type: "newCard.change"; value: string }
  | { type: "addCard" }
  | { type: "title.change"; value: string }
  | { type: "rename" }
  | { type: "archive" }
  | { type: "toggle"; itemId: number }
  | { type: "item.change"; value: string }
  | { type: "addItem" }
  | WriteDone
  | WriteFailed;

async function run(op: Op): Promise<OpResult> {
  switch (op.kind) {
    case "move": {
      const r = await api.moveCard(op.id, op.column, op.index);
      return { kind: "move", column: r.column, index: r.index };
    }
    case "rename": {
      const r = await api.renameCard(op.id, op.title);
      return { kind: "rename", title: r.title };
    }
    case "add": {
      const r = await api.addCard("todo", op.title);
      return { kind: "add", id: r.id, title: r.title };
    }
    case "archive":
      await api.archiveCard(op.id);
      return { kind: "archive" };
    case "toggle": {
      const r = await api.toggleItem(op.cardId, op.itemId, op.done);
      return { kind: "toggle", done: r.done };
    }
    case "addItem": {
      const item = await api.addItem(op.cardId, op.text);
      return { kind: "addItem", item };
    }
  }
}

/** one write to the server; reports back to the board unless the board has been discarded */
const writeLogic = fromCallback<EventObject, { op: Op }, WriteDone | WriteFailed>(({ input, sendBack }) => {
  let live = true;
  run(input.op).then(
    result => {
      if (live) sendBack({ type: "write.done", opId: input.op.opId, result });
    },
    error => {
      if (live) sendBack({ type: "write.failed", opId: input.op.opId, message: errorMessage(error) });
    },
  );
  return () => {
    live = false;
  };
});

const fetchCardsLogic = fromPromise<Card[], { column: Column }>(({ input }) => api.fetchCards(input.column));
const fetchChecklistLogic = fromPromise<Item[], { cardId: number }>(({ input }) => api.fetchChecklist(input.cardId));

const boardSetup = setup({
  types: {
    context: {} as BoardContext,
    events: {} as BoardEvent,
  },
  actors: {
    write: writeLogic,
    fetchCards: fetchCardsLogic,
    fetchChecklist: fetchChecklistLogic,
  },
  guards: {
    canSelect: ({ context, event }) =>
      event.type === "select" &&
      context.selected !== event.id &&
      findCard(boardView(context.cards, context.ops, context.lists), event.id) !== null,
  },
  actions: {
    selectCard: assign(({ event }) => ({
      selected: event.type === "select" ? event.id : null,
      titleInput: "",
      itemInput: "",
      checklistError: "",
      renameError: null,
      itemError: null,
    })),
  },
});

/** a write: shown at once (it joins the ops), then sent to the server */
const startWrite = (make: (ctx: BoardContext, event: BoardEvent, opId: number) => Op | null, clear: Partial<BoardContext> = {}) =>
  boardSetup.enqueueActions(({ context, event, enqueue }) => {
    const op = make(context, event, context.seq);
    if (!op) return;
    enqueue.assign({ ...clear, ops: [...context.ops, op], seq: context.seq + 1 });
    enqueue.spawnChild("write", { id: `write-${op.opId}`, input: { op } });
  });

export const boardMachine = boardSetup.createMachine({
  id: "board",
  type: "parallel",
  context: {
    cards: { todo: [], doing: [], done: [] },
    columnErrors: { todo: "", doing: "", done: "" },
    ops: [],
    seq: 0,
    selected: null,
    lists: {},
    checklistError: "",
    newCard: "",
    titleInput: "",
    itemInput: "",
    moveError: null,
    addError: null,
    archiveError: null,
    renameError: null,
    itemError: null,
  },
  on: {
    "newCard.change": { actions: assign({ newCard: ({ event }) => event.value }) },
    "title.change": { actions: assign({ titleInput: ({ event }) => event.value }) },
    "item.change": { actions: assign({ itemInput: ({ event }) => event.value }) },
    move: {
      actions: enqueueActions(({ context, event, enqueue, self }) => {
        const snap = self.getSnapshot();
        const ready = {
          todo: snap.matches({ todo: "ready" }),
          doing: snap.matches({ doing: "ready" }),
          done: snap.matches({ done: "ready" }),
        };
        const plan = planMove(boardView(context.cards, context.ops, context.lists), ready, event.id, event.dir);
        if (!plan) return;
        const op: Op = { opId: context.seq, kind: "move", ...plan };
        enqueue.assign({ moveError: null, ops: [...context.ops, op], seq: context.seq + 1 });
        enqueue.spawnChild("write", { id: `write-${op.opId}`, input: { op } });
      }),
    },
    addCard: {
      guard: ({ context }) => context.newCard.trim() !== "",
      actions: startWrite((ctx, _event, opId) => ({ opId, kind: "add", title: ctx.newCard.trim() }), { newCard: "", addError: null }),
    },
    "write.done": {
      actions: [
        assign(({ context, event }) => {
          const op = context.ops.find(o => o.opId === event.opId);
          if (!op) return {};
          const { cards, lists } = commit(context.cards, context.lists, op, event.result);
          return { cards, lists, ops: context.ops.filter(o => o !== op) };
        }),
        stopChild(({ event }) => `write-${event.opId}`),
      ],
    },
    "write.failed": {
      actions: [
        assign(({ context, event }) => {
          const op = context.ops.find(o => o.opId === event.opId);
          if (!op) return {};
          const ops = context.ops.filter(o => o !== op);
          const message = event.message;
          switch (op.kind) {
            case "move":
              return { ops, moveError: message };
            case "add":
              return { ops, addError: message };
            case "archive":
              return { ops, archiveError: message };
            case "rename":
              return { ops, renameError: { cardId: op.id, message } };
            case "toggle":
            case "addItem":
              return { ops, itemError: { cardId: op.cardId, message } };
          }
        }),
        stopChild(({ event }) => `write-${event.opId}`),
      ],
    },
  },
  states: {
    todo: {
      initial: "loading",
      states: {
        loading: {
          invoke: {
            src: "fetchCards",
            input: { column: "todo" },
            onDone: { target: "ready", actions: assign({ cards: ({ context, event }) => ({ ...context.cards, todo: event.output }) }) },
            onError: {
              target: "failed",
              actions: assign({ columnErrors: ({ context, event }) => ({ ...context.columnErrors, todo: errorMessage(event.error) }) }),
            },
          },
        },
        failed: { on: { "retry.todo": "loading" } },
        ready: {},
      },
    },
    doing: {
      initial: "loading",
      states: {
        loading: {
          invoke: {
            src: "fetchCards",
            input: { column: "doing" },
            onDone: { target: "ready", actions: assign({ cards: ({ context, event }) => ({ ...context.cards, doing: event.output }) }) },
            onError: {
              target: "failed",
              actions: assign({ columnErrors: ({ context, event }) => ({ ...context.columnErrors, doing: errorMessage(event.error) }) }),
            },
          },
        },
        failed: { on: { "retry.doing": "loading" } },
        ready: {},
      },
    },
    done: {
      initial: "loading",
      states: {
        loading: {
          invoke: {
            src: "fetchCards",
            input: { column: "done" },
            onDone: { target: "ready", actions: assign({ cards: ({ context, event }) => ({ ...context.cards, done: event.output }) }) },
            onError: {
              target: "failed",
              actions: assign({ columnErrors: ({ context, event }) => ({ ...context.columnErrors, done: errorMessage(event.error) }) }),
            },
          },
        },
        failed: { on: { "retry.done": "loading" } },
        ready: {},
      },
    },
    detail: {
      initial: "none",
      on: {
        archive: {
          guard: ({ context }) => context.selected !== null,
          target: ".none",
          actions: [
            startWrite((ctx, _event, opId) => (ctx.selected === null ? null : { opId, kind: "archive", id: ctx.selected }), {
              archiveError: null,
            }),
            assign({ selected: null, titleInput: "", itemInput: "", renameError: null, itemError: null }),
          ],
        },
        rename: {
          guard: ({ context }) => context.selected !== null && context.titleInput.trim() !== "",
          actions: startWrite(
            (ctx, _event, opId) => (ctx.selected === null ? null : { opId, kind: "rename", id: ctx.selected, title: ctx.titleInput.trim() }),
            { renameError: null },
          ),
        },
        addItem: {
          guard: ({ context }) => context.selected !== null && context.itemInput.trim() !== "",
          actions: startWrite(
            (ctx, _event, opId) => (ctx.selected === null ? null : { opId, kind: "addItem", cardId: ctx.selected, text: ctx.itemInput.trim() }),
            { itemInput: "", itemError: null },
          ),
        },
      },
      states: {
        none: {
          on: { select: { guard: "canSelect", target: "selected", actions: "selectCard" } },
        },
        selected: {
          // selecting another card starts the detail afresh (its checklist loads again)
          on: { select: { guard: "canSelect", target: "selected", reenter: true, actions: "selectCard" } },
          initial: "loading",
          states: {
            loading: {
              invoke: {
                src: "fetchChecklist",
                input: ({ context }) => ({ cardId: context.selected ?? -1 }),
                onDone: {
                  target: "ready",
                  actions: assign(({ context, event }) => {
                    const id = context.selected;
                    if (id === null) return {};
                    return { lists: { ...context.lists, [id]: mergeFetchedList(context.lists[id], event.output, context.ops, id) } };
                  }),
                },
                onError: {
                  target: "failed",
                  actions: assign({ checklistError: ({ event }) => errorMessage(event.error) }),
                },
              },
            },
            failed: {},
            ready: {
              on: {
                toggle: {
                  actions: startWrite(
                    (ctx, event, opId) => {
                      const cardId = ctx.selected;
                      if (cardId === null || event.type !== "toggle") return null;
                      const items = checklistView(ctx.lists[cardId] ?? [], ctx.ops, cardId);
                      const item = items.find(i => i.id === event.itemId);
                      if (!item) return null;
                      return { opId, kind: "toggle", cardId, itemId: event.itemId, done: !item.done };
                    },
                    { itemError: null },
                  ),
                },
              },
            },
          },
        },
      },
    },
  },
});

