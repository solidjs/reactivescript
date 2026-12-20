import { assertEvent, assign, enqueueActions, fromPromise, setup } from "xstate";
import type { DoneActorEvent, ErrorActorEvent } from "xstate";
import * as api from "./api";
import type { Card, Column, Item } from "./api";
import {
  type BoardData,
  type Op,
  type OpRequest,
  COLUMNS,
  WIP_LIMIT,
  emptyBoard,
  errorMessage,
  findCard,
  fold,
  view,
  withChecklist,
  withColumn,
} from "./model";

export type Direction = "left" | "right" | "up" | "down";

type OpOutput = { seq: number; result: unknown };

/** one write to the server; the parent matches the answer to the write by `seq` */
const writeLogic = fromPromise<OpOutput, Op>(async ({ input: op }) => {
  switch (op.kind) {
    case "move":
      return { seq: op.seq, result: await api.moveCard(op.id, op.column, op.index) };
    case "add":
      return { seq: op.seq, result: await api.addCard(op.column, op.title) };
    case "archive":
      return { seq: op.seq, result: await api.archiveCard(op.id) };
    case "rename":
      return { seq: op.seq, result: await api.renameCard(op.id, op.title) };
    case "toggle":
      return { seq: op.seq, result: await api.toggleItem(op.cardId, op.itemId, op.done) };
    case "addItem":
      return { seq: op.seq, result: await api.addItem(op.cardId, op.text) };
  }
});

const fetchCardsLogic = fromPromise<Card[], { column: Column }>(({ input }) => api.fetchCards(input.column));
const fetchChecklistLogic = fromPromise<Item[], { cardId: number }>(({ input }) => api.fetchChecklist(input.cardId));

type Context = {
  base: BoardData;
  ops: Op[];
  seq: number;
  ready: Record<Column, boolean>;
  columnErrors: Record<Column, string>;
  selected: number | null;
  checklistError: string;
  moveError: string | null;
  addError: string | null;
  archiveError: string | null;
  renameError: string | null;
  itemError: string | null;
};

type Events =
  | { type: "RETRY"; column: Column }
  | { type: "MOVE"; id: number; dir: Direction }
  | { type: "ADD_CARD"; title: string }
  | { type: "SELECT"; id: number }
  | { type: "RENAME"; title: string }
  | { type: "ARCHIVE" }
  | { type: "TOGGLE"; itemId: number }
  | { type: "ADD_ITEM"; text: string }
  | DoneActorEvent<OpOutput>
  | DoneActorEvent<Card[]>
  | ErrorActorEvent;

const OP_PREFIX = "write:";

/** where a move button sends a card, from what the page shows now; null when it has nowhere (allowed) to go */
export function moveTarget(shown: BoardData, ready: Record<Column, boolean>, id: number, dir: Direction): { column: Column; index: number } | null {
  const found = findCard(shown, id);
  if (!found) return null;
  const col = COLUMNS.indexOf(found.column);
  if (dir === "up" || dir === "down") {
    const index = found.index + (dir === "up" ? -1 : 1);
    if (index < 0 || index >= shown.cards[found.column].length) return null;
    return { column: found.column, index };
  }
  const target = COLUMNS[col + (dir === "left" ? -1 : 1)];
  if (!target || !ready[target]) return null;
  if (target === "doing" && shown.cards.doing.length >= WIP_LIMIT) return null;
  return { column: target, index: shown.cards[target].length };
}

function columnRegion(column: Column) {
  return {
    initial: "loading",
    states: {
      loading: {
        entry: { type: "columnLoading", params: { column } },
        invoke: {
          src: "fetchCards",
          input: { column },
          onDone: { target: "ready", actions: { type: "columnLoaded", params: { column } } },
          onError: { target: "error", actions: { type: "columnFailed", params: { column } } },
        },
      },
      error: {
        on: { RETRY: { guard: { type: "isColumn", params: { column } }, target: "loading" } },
      },
      ready: {},
    },
  } as const;
}

export const boardMachine = setup({
  types: {
    context: {} as Context,
    events: {} as Events,
  },
  actors: {
    write: writeLogic,
    fetchCards: fetchCardsLogic,
    fetchChecklist: fetchChecklistLogic,
  },
  actions: {
    columnLoading: assign(({ context }, { column }: { column: Column }) => ({ ready: { ...context.ready, [column]: false } })),
    columnLoaded: assign(({ context, event }, { column }: { column: Column }) => ({
      base: withColumn(context.base, column, (event as DoneActorEvent<Card[]>).output),
      ready: { ...context.ready, [column]: true },
    })),
    columnFailed: assign(({ context, event }, { column }: { column: Column }) => ({
      columnErrors: { ...context.columnErrors, [column]: errorMessage((event as ErrorActorEvent).error) },
    })),
    select: assign(({ event }) => {
      assertEvent(event, "SELECT");
      return { selected: event.id, renameError: null, itemError: null, checklistError: "" };
    }),
    /** queue a write: it shows at once, and goes to the server */
    startWrite: enqueueActions(({ context, enqueue }, request: OpRequest) => {
      const op = { ...request, seq: context.seq, confirmed: false } as Op;
      enqueue.assign({ ops: [...context.ops, op], seq: context.seq + 1 });
      enqueue.spawnChild("write", { id: `${OP_PREFIX}${op.seq}`, input: op });
    }),
  },
  guards: {
    isColumn: ({ event }, { column }: { column: Column }) => event.type === "RETRY" && event.column === column,
    canSelect: ({ context, event }) =>
      event.type === "SELECT" && event.id !== context.selected && findCard(view(context.base, context.ops), event.id) !== null,
    isWrite: ({ event }) => "actorId" in event && event.actorId.startsWith(OP_PREFIX),
  },
}).createMachine({
  id: "board",
  type: "parallel",
  context: {
    base: emptyBoard(),
    ops: [],
    seq: 0,
    ready: { todo: false, doing: false, done: false },
    columnErrors: { todo: "", doing: "", done: "" },
    selected: null,
    checklistError: "",
    moveError: null,
    addError: null,
    archiveError: null,
    renameError: null,
    itemError: null,
  },
  on: {
    "xstate.done.actor.*": {
      guard: "isWrite",
      actions: assign(({ context, event }) => {
        const { seq, result } = (event as DoneActorEvent<OpOutput>).output;
        const ops = context.ops.map(op => (op.seq === seq ? ({ ...op, confirmed: true, result } as Op) : op));
        return fold(context.base, ops);
      }),
    },
    "xstate.error.actor.*": {
      guard: "isWrite",
      actions: assign(({ context, event }) => {
        const seq = Number((event as ErrorActorEvent).actorId.slice(OP_PREFIX.length));
        const failed = context.ops.find(op => op.seq === seq);
        const message = errorMessage((event as ErrorActorEvent).error);
        const rest = context.ops.filter(op => op.seq !== seq);
        const next: Partial<Context> = fold(context.base, rest);
        switch (failed?.kind) {
          case "move":
            next.moveError = message;
            break;
          case "add":
            next.addError = message;
            break;
          case "archive":
            next.archiveError = message;
            break;
          case "rename":
            if (context.selected === failed.id) next.renameError = message;
            break;
          case "toggle":
          case "addItem":
            if (context.selected === failed.cardId) next.itemError = message;
            break;
        }
        return next;
      }),
    },
    MOVE: {
      actions: enqueueActions(({ context, event, enqueue }) => {
        const to = moveTarget(view(context.base, context.ops), context.ready, event.id, event.dir);
        if (!to) return;
        enqueue.assign({ moveError: null });
        enqueue({ type: "startWrite", params: { kind: "move", id: event.id, column: to.column, index: to.index } });
      }),
    },
    ADD_CARD: {
      guard: ({ event }) => event.title.trim() !== "",
      actions: [
        assign({ addError: null }),
        { type: "startWrite", params: ({ event }) => ({ kind: "add", column: "todo", title: event.title.trim() }) },
      ],
    },
  },
  states: {
    columns: {
      type: "parallel",
      states: {
        todo: columnRegion("todo"),
        doing: columnRegion("doing"),
        done: columnRegion("done"),
      },
    },
    detail: {
      initial: "none",
      states: {
        none: {
          on: { SELECT: { guard: "canSelect", target: "selected", actions: "select" } },
        },
        selected: {
          initial: "loading",
          states: {
            loading: {
              invoke: {
                src: "fetchChecklist",
                input: ({ context }) => ({ cardId: context.selected! }),
                onDone: {
                  target: "ready",
                  actions: assign(({ context, event }) => ({ base: withChecklist(context.base, context.selected!, event.output) })),
                },
                onError: {
                  target: "error",
                  actions: assign(({ event }) => ({ checklistError: errorMessage(event.error) })),
                },
              },
            },
            ready: {
              on: {
                TOGGLE: {
                  actions: enqueueActions(({ context, event, enqueue }) => {
                    const cardId = context.selected!;
                    const item = view(context.base, context.ops).items[cardId]?.find(i => i.id === event.itemId);
                    if (!item || item.adding) return;
                    enqueue.assign({ itemError: null });
                    enqueue({ type: "startWrite", params: { kind: "toggle", cardId, itemId: event.itemId, done: !item.done } });
                  }),
                },
                ADD_ITEM: {
                  guard: ({ event }) => event.text.trim() !== "",
                  actions: [
                    assign({ itemError: null }),
                    { type: "startWrite", params: ({ context, event }) => ({ kind: "addItem", cardId: context.selected!, text: event.text.trim() }) },
                  ],
                },
              },
            },
            error: {},
          },
          on: {
            // a different card: the selected state starts over (its checklist load with it)
            SELECT: { guard: "canSelect", target: "selected", reenter: true, actions: "select" },
            RENAME: {
              guard: ({ event }) => event.title.trim() !== "",
              actions: [
                assign({ renameError: null }),
                { type: "startWrite", params: ({ context, event }) => ({ kind: "rename", id: context.selected!, title: event.title.trim() }) },
              ],
            },
            ARCHIVE: {
              target: "none",
              actions: [
                assign({ archiveError: null }),
                { type: "startWrite", params: ({ context }) => ({ kind: "archive", id: context.selected! }) },
                assign({ selected: null, renameError: null, itemError: null }),
              ],
            },
          },
        },
      },
    },
  },
});
