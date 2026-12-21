import { assign, enqueueActions, fromPromise, setup, stopChild } from "xstate";
import * as api from "./api";
import type { Card, Column, Item } from "./api";
import {
  COLUMNS,
  WIP_LIMIT,
  cardView,
  emptyBoard,
  findCard,
  itemView,
  settle,
  view,
  type BoardData,
  type Op,
} from "./boardModel";
import { errorMessage, writeRequest, type WriteFail, type WriteOk } from "./request";

export type Direction = "left" | "right" | "up" | "down";

export type BoardEvent =
  | { type: "retry"; column: Column }
  | { type: "move"; id: number; dir: Direction }
  | { type: "newCard.change"; value: string }
  | { type: "addCard" }
  | { type: "select"; id: number }
  | { type: "title.change"; value: string }
  | { type: "rename" }
  | { type: "archive" }
  | { type: "item.change"; value: string }
  | { type: "addItem" }
  | { type: "toggle"; itemId: number }
  | WriteOk
  | WriteFail;

export type BoardContext = {
  /** what the server last confirmed */
  base: BoardData;
  /** writes not yet folded into base, oldest first */
  ops: Op[];
  nextOpId: number;
  colErrors: Record<Column, string>;
  selected: number | null;
  checklistError: string;
  newCard: string;
  titleDraft: string;
  itemDraft: string;
  moveError: string | null;
  addError: string | null;
  archiveError: string | null;
  renameError: string | null;
  itemError: string | null;
};

type NewOp = Op extends infer T ? (T extends Op ? Omit<T, "opId" | "confirmed"> : never) : never;

const NEXT: Record<Column, Column | null> = { todo: "doing", doing: "done", done: null };
const PREV: Record<Column, Column | null> = { todo: null, doing: "todo", done: "doing" };

/** Where a move button would take card `id`, as the board is shown now; null when it has nowhere to go. */
export function moveTarget(data: BoardData, id: number, dir: Direction): { to: Column; index: number } | null {
  const at = findCard(data, id);
  if (!at) return null;
  const col = data.cols[at.column];
  if (dir === "up" || dir === "down") {
    const index = at.index + (dir === "up" ? -1 : 1);
    // only swap with a card the server knows (not one still being added)
    if (index < 0 || index >= col.length || col[index].id === null) return null;
    return { to: at.column, index };
  }
  const to = dir === "left" ? PREV[at.column] : NEXT[at.column];
  if (!to) return null;
  return { to, index: data.cols[to].length };
}

/** Moves into Doing from another column are held back while Doing is full. */
export const blockedByWip = (data: BoardData, from: Column, to: Column) =>
  to === "doing" && from !== "doing" && data.cols.doing.length >= WIP_LIMIT;

function run(op: NewOp): () => Promise<unknown> {
  switch (op.kind) {
    case "move":
      return () => api.moveCard(op.id, op.to, op.index);
    case "add":
      return () => api.addCard(op.column, op.title);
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

function confirm(op: Op, result: unknown): Op {
  switch (op.kind) {
    case "add": {
      const r = result as { id: number; title?: string };
      return { ...op, confirmed: true, result: { id: r.id, title: r.title ?? op.title } };
    }
    case "rename": {
      const r = result as { title?: string } | undefined;
      return { ...op, confirmed: true, result: { title: r?.title ?? op.title } };
    }
    case "toggle": {
      const r = result as { done?: boolean } | undefined;
      return { ...op, confirmed: true, result: { done: r?.done ?? op.done } };
    }
    case "addItem": {
      const r = result as Partial<Item> & { id: number };
      return { ...op, confirmed: true, result: { id: r.id, text: r.text ?? op.text, done: r.done ?? false } };
    }
    default:
      return { ...op, confirmed: true };
  }
}

const initialContext = (): BoardContext => ({
  base: emptyBoard(),
  ops: [],
  nextOpId: 1,
  colErrors: { todo: "", doing: "", done: "" },
  selected: null,
  checklistError: "",
  newCard: "",
  titleDraft: "",
  itemDraft: "",
  moveError: null,
  addError: null,
  archiveError: null,
  renameError: null,
  itemError: null,
});

export const boardMachine = setup({
  types: {
    context: {} as BoardContext,
    events: {} as BoardEvent,
  },
  actors: {
    fetchCards: fromPromise<Card[], { column: Column }>(({ input }) => api.fetchCards(input.column)),
    fetchChecklist: fromPromise<Item[], { id: number }>(({ input }) => api.fetchChecklist(input.id)),
    writeRequest,
  },
  actions: {
    storeColumn: assign(({ context }, params: { column: Column; cards: Card[] }) => ({
      base: { ...context.base, cols: { ...context.base.cols, [params.column]: params.cards.map(cardView) } },
    })),
    storeColumnError: assign(({ context }, params: { column: Column; error: unknown }) => ({
      colErrors: { ...context.colErrors, [params.column]: errorMessage(params.error) },
    })),
    storeChecklist: assign(({ context }, params: { id: number; items: Item[] }) => {
      const lists = { ...context.base.lists, [params.id]: params.items.map(itemView) };
      let base: BoardData = { ...context.base, lists };
      // the checklist is the freshest word on the card's counts
      const at = findCard(base, params.id);
      if (at) {
        const col = base.cols[at.column].slice();
        col[at.index] = { ...at.card, done: params.items.filter(i => i.done).length, total: params.items.length };
        base = { ...base, cols: { ...base.cols, [at.column]: col } };
      }
      return { base };
    }),
    selectCard: assign(({ event }) => {
      if (event.type !== "select") return {};
      return { selected: event.id, titleDraft: "", itemDraft: "", renameError: null, itemError: null, checklistError: "" };
    }),
    /** start a write: log it (so the screen shows it at once) and send it to the server */
    write: enqueueActions(({ context, enqueue }, params: { op: NewOp; patch?: Partial<BoardContext> }) => {
      const opId = context.nextOpId;
      const op = { ...params.op, opId, confirmed: false } as Op;
      enqueue.assign({ ...params.patch, ops: [...context.ops, op], nextOpId: opId + 1 });
      enqueue.spawnChild("writeRequest", { id: `op-${opId}`, input: { opId, run: run(params.op) } });
    }),
  },
  guards: {
    canSelect: ({ context, event }) => {
      if (event.type !== "select" || event.id === context.selected) return false;
      return findCard(view(context.base, context.ops), event.id) !== null;
    },
    isColumn: ({ event }, params: { column: Column }) => event.type === "retry" && event.column === params.column,
  },
}).createMachine({
  id: "board",
  type: "parallel",
  context: initialContext,
  states: {
    todo: {
      initial: "loading",
      states: {
        loading: {
          invoke: {
            src: "fetchCards",
            input: { column: "todo" },
            onDone: { target: "ready", actions: { type: "storeColumn", params: ({ event }) => ({ column: "todo", cards: event.output }) } },
            onError: { target: "failed", actions: { type: "storeColumnError", params: ({ event }) => ({ column: "todo", error: event.error }) } },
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
          invoke: {
            src: "fetchCards",
            input: { column: "doing" },
            onDone: { target: "ready", actions: { type: "storeColumn", params: ({ event }) => ({ column: "doing", cards: event.output }) } },
            onError: { target: "failed", actions: { type: "storeColumnError", params: ({ event }) => ({ column: "doing", error: event.error }) } },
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
          invoke: {
            src: "fetchCards",
            input: { column: "done" },
            onDone: { target: "ready", actions: { type: "storeColumn", params: ({ event }) => ({ column: "done", cards: event.output }) } },
            onError: { target: "failed", actions: { type: "storeColumnError", params: ({ event }) => ({ column: "done", error: event.error }) } },
          },
        },
        failed: { on: { retry: { guard: { type: "isColumn", params: { column: "done" } }, target: "loading" } } },
        ready: {},
      },
    },
    detail: {
      initial: "idle",
      states: {
        idle: {
          on: {
            select: { guard: "canSelect", target: "open", reenter: true, actions: "selectCard" },
          },
        },
        open: {
          initial: "loading",
          on: {
            select: { guard: "canSelect", target: "open", reenter: true, actions: "selectCard" },
            "title.change": { actions: assign({ titleDraft: ({ event }) => event.value }) },
            "item.change": { actions: assign({ itemDraft: ({ event }) => event.value }) },
            rename: {
              guard: ({ context }) => context.titleDraft.trim() !== "" && context.selected !== null,
              actions: {
                type: "write",
                params: ({ context }) => ({
                  op: { kind: "rename", id: context.selected ?? -1, title: context.titleDraft.trim() },
                  patch: { titleDraft: "", renameError: null },
                }),
              },
            },
            archive: {
              guard: ({ context }) => context.selected !== null,
              target: "idle",
              actions: [
                {
                  type: "write",
                  params: ({ context }) => ({
                    op: { kind: "archive", id: context.selected ?? -1 },
                    patch: { archiveError: null },
                  }),
                },
                assign({ selected: null, titleDraft: "", itemDraft: "", renameError: null, itemError: null }),
              ],
            },
          },
          states: {
            loading: {
              invoke: {
                src: "fetchChecklist",
                input: ({ context }) => ({ id: context.selected ?? -1 }),
                onDone: {
                  target: "ready",
                  actions: { type: "storeChecklist", params: ({ context, event }) => ({ id: context.selected ?? -1, items: event.output }) },
                },
                onError: { target: "failed", actions: assign({ checklistError: ({ event }) => errorMessage(event.error) }) },
              },
            },
            failed: {},
            ready: {
              on: {
                toggle: {
                  actions: enqueueActions(({ context, event, enqueue }) => {
                    const cardId = context.selected;
                    if (cardId === null) return;
                    const item = view(context.base, context.ops).lists[cardId]?.find(i => i.id === event.itemId);
                    if (!item || item.id === null) return;
                    enqueue({
                      type: "write",
                      params: { op: { kind: "toggle", cardId, itemId: item.id, done: !item.done }, patch: { itemError: null } },
                    });
                  }),
                },
                addItem: {
                  guard: ({ context }) => context.itemDraft.trim() !== "" && context.selected !== null,
                  actions: {
                    type: "write",
                    params: ({ context }) => ({
                      op: { kind: "addItem", cardId: context.selected ?? -1, text: context.itemDraft.trim() },
                      patch: { itemDraft: "", itemError: null },
                    }),
                  },
                },
              },
            },
          },
        },
      },
    },
  },
  on: {
    "newCard.change": { actions: assign({ newCard: ({ event }) => event.value }) },
    addCard: {
      guard: ({ context }) => context.newCard.trim() !== "",
      actions: {
        type: "write",
        params: ({ context }) => ({
          op: { kind: "add", column: "todo", title: context.newCard.trim() },
          patch: { newCard: "", addError: null },
        }),
      },
    },
    move: {
      actions: enqueueActions(({ context, event, enqueue }) => {
        const shown = view(context.base, context.ops);
        const at = findCard(shown, event.id);
        const target = moveTarget(shown, event.id, event.dir);
        if (!at || !target || blockedByWip(shown, at.column, target.to)) return;
        enqueue({
          type: "write",
          params: { op: { kind: "move", id: event.id, to: target.to, index: target.index }, patch: { moveError: null } },
        });
      }),
    },
    "write.ok": {
      actions: [
        assign(({ context, event }) => settle(context.base, context.ops.map(op => (op.opId === event.opId ? confirm(op, event.result) : op)))),
        stopChild(({ event }) => `op-${event.opId}`),
      ],
    },
    "write.fail": {
      actions: [
        assign(({ context, event }) => {
          const op = context.ops.find(o => o.opId === event.opId);
          if (!op) return {};
          const patch: Partial<BoardContext> = settle(
            context.base,
            context.ops.filter(o => o.opId !== event.opId),
          );
          switch (op.kind) {
            case "move":
              patch.moveError = `move error: ${event.message}`;
              break;
            case "add":
              patch.addError = `add error: ${event.message}`;
              break;
            case "archive":
              patch.archiveError = `archive error: ${event.message}`;
              break;
            case "rename":
              if (context.selected === op.id) patch.renameError = `rename error: ${event.message}`;
              break;
            case "toggle":
            case "addItem":
              if (context.selected === op.cardId) patch.itemError = `item error: ${event.message}`;
              break;
          }
          return patch;
        }),
        stopChild(({ event }) => `op-${event.opId}`),
      ],
    },
  },
});

export { COLUMNS };
