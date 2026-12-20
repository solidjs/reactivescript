import { assign, fromPromise, setup, spawnChild, type DoneActorEvent, type ErrorActorEvent } from "xstate";
import * as api from "../api";
import type { Card, Item } from "../api";
import {
  COLUMNS, WIP_LIMIT, display, emptyBoard, findCard, fold, toBoardCard, toBoardItem, withResult,
  type BoardData, type Column, type Op, type OpResult,
} from "./model";

export type Direction = "left" | "right" | "up" | "down";

type Errors = { move: string | null; add: string | null; archive: string | null; rename: string | null; item: string | null };

export type BoardContext = {
  /** the server's answers, with the accepted writes folded in */
  board: BoardData;
  /** writes not yet folded in, oldest first */
  ops: Op[];
  nextOpId: number;
  colErrors: Record<Column, string | null>;
  selected: number | null;
  checklistError: string | null;
  errors: Errors;
};

export type BoardEvent =
  | { type: "retry"; col: Column }
  | { type: "select"; id: number }
  | { type: "move"; id: number; dir: Direction }
  | { type: "add"; title: string }
  | { type: "archive" }
  | { type: "rename"; title: string }
  | { type: "toggle"; itemId: number }
  | { type: "addItem"; text: string }
  | { type: "retryChecklist" }
  | DoneActorEvent<OpResult, string>
  | ErrorActorEvent<unknown, string>;

type NewOp = Op extends infer O ? (O extends Op ? Omit<O, "opId" | "accepted"> : never) : never;

const OP_PREFIX = "op-";
const opIdOf = (actorId: string) => (actorId.startsWith(OP_PREFIX) ? Number(actorId.slice(OP_PREFIX.length)) : null);
export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Sends one write to the server. */
const runOp = fromPromise<OpResult, Op>(async ({ input: op }) => {
  switch (op.kind) {
    case "move":
      await api.moveCard(op.id, op.to, op.index);
      return { kind: "move" };
    case "add": {
      const card = await api.addCard("todo", op.title);
      return { kind: "add", card: { id: card.id, title: card.title } };
    }
    case "archive":
      await api.archiveCard(op.id);
      return { kind: "archive" };
    case "rename": {
      const res = await api.renameCard(op.id, op.title);
      return { kind: "rename", title: res.title };
    }
    case "toggle": {
      const res = await api.toggleItem(op.cardId, op.itemId, op.done);
      return { kind: "toggle", done: res.done };
    }
    case "addItem": {
      const item = await api.addItem(op.cardId, op.text);
      return { kind: "addItem", item };
    }
  }
});

const shown = (context: BoardContext) => display(context.board, context.ops);

/** Where a move button sends a card, as shown; null when it has nowhere to go (or Doing is full). */
export function planMove(shownBoard: BoardData, id: number, dir: Direction): { to: Column; index: number } | null {
  const at = findCard(shownBoard, id);
  if (!at) return null;
  if (dir === "up") return at.index > 0 ? { to: at.col, index: at.index - 1 } : null;
  const own = shownBoard.cols[at.col] ?? [];
  if (dir === "down") return at.index < own.length - 1 ? { to: at.col, index: at.index + 1 } : null;
  const to = COLUMNS[COLUMNS.indexOf(at.col) + (dir === "left" ? -1 : 1)];
  if (!to) return null;
  const target = shownBoard.cols[to];
  if (!target) return null;
  if (to === "doing" && target.length >= WIP_LIMIT) return null;
  return { to, index: target.length };
}

const selectedItem = (context: BoardContext, itemId: number) =>
  context.selected === null ? undefined : shown(context).checklists[context.selected]?.find(i => i.id === itemId);

const storeColumn = (context: BoardContext, col: Column, cards: Card[]) => ({
  board: { ...context.board, cols: { ...context.board.cols, [col]: cards.map(toBoardCard) } },
  colErrors: { ...context.colErrors, [col]: null },
});

export const boardMachine = setup({
  types: {
    context: {} as BoardContext,
    events: {} as BoardEvent,
  },
  actors: {
    fetchCards: fromPromise<Card[], Column>(({ input }) => api.fetchCards(input)),
    fetchChecklist: fromPromise<Item[], number>(({ input }) => api.fetchChecklist(input)),
    runOp,
  },
  actions: {
    /** records a write (it shows at once) and sends it to the server */
    start: assign(({ context }, params: { op: NewOp; clear: (keyof Errors)[] }) => {
      const errors = { ...context.errors };
      for (const k of params.clear) errors[k] = null;
      const op = { ...params.op, opId: context.nextOpId, accepted: false } as Op;
      return { ops: [...context.ops, op], nextOpId: context.nextOpId + 1, errors };
    }),
    launch: spawnChild("runOp", {
      id: ({ context }) => `${OP_PREFIX}${context.nextOpId - 1}`,
      input: ({ context }) => context.ops[context.ops.length - 1],
    }),
    select: assign(({ context, event }) =>
      event.type === "select" ? { selected: event.id, errors: { ...context.errors, rename: null, item: null } } : {},
    ),
    accepted: assign(({ context }, params: { opId: number; result: OpResult }) =>
      fold(context.board, context.ops.map(o => (o.opId === params.opId ? withResult(o, params.result) : o))),
    ),
    declined: assign(({ context }, params: { opId: number; error: unknown }) => {
      const op = context.ops.find(o => o.opId === params.opId);
      if (!op) return {};
      const ops = context.ops.filter(o => o !== op);
      const message = messageOf(params.error);
      const errors = { ...context.errors };
      switch (op.kind) {
        case "move": errors.move = message; break;
        case "add": errors.add = message; break;
        case "archive": errors.archive = message; break;
        case "rename": if (context.selected === op.id) errors.rename = message; break;
        case "toggle": case "addItem": if (context.selected === op.cardId) errors.item = message; break;
      }
      return { ...fold(context.board, ops), errors };
    }),
  },
  guards: {
    canSelect: ({ context, event }) =>
      event.type === "select" && event.id !== context.selected && findCard(shown(context), event.id) !== null,
    isOp: ({ event }) => "actorId" in event && opIdOf(event.actorId) !== null,
  },
}).createMachine({
  id: "board",
  type: "parallel",
  context: {
    board: emptyBoard,
    ops: [],
    nextOpId: 1,
    colErrors: { todo: null, doing: null, done: null },
    selected: null,
    checklistError: null,
    errors: { move: null, add: null, archive: null, rename: null, item: null },
  },
  on: {
    "xstate.done.actor.*": {
      guard: "isOp",
      actions: {
        type: "accepted",
        params: ({ event }) => ({ opId: opIdOf((event as DoneActorEvent<OpResult, string>).actorId)!, result: (event as DoneActorEvent<OpResult, string>).output }),
      },
    },
    "xstate.error.actor.*": {
      guard: "isOp",
      actions: {
        type: "declined",
        params: ({ event }) => ({ opId: opIdOf((event as ErrorActorEvent<unknown, string>).actorId)!, error: (event as ErrorActorEvent<unknown, string>).error }),
      },
    },
    move: {
      guard: ({ context, event }) => planMove(shown(context), event.id, event.dir) !== null,
      actions: [
        {
          type: "start",
          params: ({ context, event }) => ({ op: { kind: "move", id: event.id, ...planMove(shown(context), event.id, event.dir)! }, clear: ["move"] }),
        },
        "launch",
      ],
    },
    add: {
      guard: ({ context, event }) => event.title.trim() !== "" && context.board.cols.todo !== null,
      actions: [{ type: "start", params: ({ event }) => ({ op: { kind: "add", title: event.title.trim() }, clear: ["add"] }) }, "launch"],
    },
  },
  states: {
    todo: {
      initial: "loading",
      states: {
        loading: {
          invoke: {
            id: "fetchCards-todo",
            src: "fetchCards",
            input: "todo",
            onDone: { target: "ready", actions: assign(({ context, event }) => storeColumn(context, "todo", event.output)) },
            onError: { target: "failed", actions: assign(({ context, event }) => ({ colErrors: { ...context.colErrors, todo: messageOf(event.error) } })) },
          },
        },
        failed: { on: { retry: { guard: ({ event }) => event.col === "todo", target: "loading" } } },
        ready: {},
      },
    },
    doing: {
      initial: "loading",
      states: {
        loading: {
          invoke: {
            id: "fetchCards-doing",
            src: "fetchCards",
            input: "doing",
            onDone: { target: "ready", actions: assign(({ context, event }) => storeColumn(context, "doing", event.output)) },
            onError: { target: "failed", actions: assign(({ context, event }) => ({ colErrors: { ...context.colErrors, doing: messageOf(event.error) } })) },
          },
        },
        failed: { on: { retry: { guard: ({ event }) => event.col === "doing", target: "loading" } } },
        ready: {},
      },
    },
    done: {
      initial: "loading",
      states: {
        loading: {
          invoke: {
            id: "fetchCards-done",
            src: "fetchCards",
            input: "done",
            onDone: { target: "ready", actions: assign(({ context, event }) => storeColumn(context, "done", event.output)) },
            onError: { target: "failed", actions: assign(({ context, event }) => ({ colErrors: { ...context.colErrors, done: messageOf(event.error) } })) },
          },
        },
        failed: { on: { retry: { guard: ({ event }) => event.col === "done", target: "loading" } } },
        ready: {},
      },
    },
    detail: {
      initial: "none",
      states: {
        none: {
          on: { select: { guard: "canSelect", target: "open", actions: "select" } },
        },
        open: {
          initial: "loading",
          on: {
            // a new card: start the detail over, so its checklist loads afresh
            select: { guard: "canSelect", target: ".loading", reenter: true, actions: "select" },
            archive: {
              guard: ({ context }) => context.selected !== null && findCard(shown(context), context.selected) !== null,
              target: "none",
              actions: [
                { type: "start", params: ({ context }) => ({ op: { kind: "archive", id: context.selected! }, clear: ["archive"] }) },
                "launch",
                assign(({ context }) => ({ selected: null, errors: { ...context.errors, rename: null, item: null } })),
              ],
            },
            rename: {
              guard: ({ context, event }) => event.title.trim() !== "" && context.selected !== null && findCard(shown(context), context.selected) !== null,
              actions: [{ type: "start", params: ({ context, event }) => ({ op: { kind: "rename", id: context.selected!, title: event.title.trim() }, clear: ["rename"] }) }, "launch"],
            },
          },
          states: {
            loading: {
              entry: assign({ checklistError: null }),
              invoke: {
                id: "fetchChecklist",
                src: "fetchChecklist",
                input: ({ context }) => context.selected!,
                onDone: {
                  target: "ready",
                  actions: assign(({ context, event }) => ({
                    board: { ...context.board, checklists: { ...context.board.checklists, [context.selected!]: event.output.map(toBoardItem) } },
                  })),
                },
                onError: { target: "failed", actions: assign(({ event }) => ({ checklistError: messageOf(event.error) })) },
              },
            },
            failed: { on: { retryChecklist: { target: "loading" } } },
            ready: {
              on: {
                toggle: {
                  guard: ({ context, event }) => selectedItem(context, event.itemId) !== undefined,
                  actions: [
                    {
                      type: "start",
                      params: ({ context, event }) => ({
                        op: { kind: "toggle", cardId: context.selected!, itemId: event.itemId, done: !selectedItem(context, event.itemId)!.done },
                        clear: ["item"],
                      }),
                    },
                    "launch",
                  ],
                },
                addItem: {
                  guard: ({ event }) => event.text.trim() !== "",
                  actions: [{ type: "start", params: ({ context, event }) => ({ op: { kind: "addItem", cardId: context.selected!, text: event.text.trim() }, clear: ["item"] }) }, "launch"],
                },
              },
            },
          },
        },
      },
    },
  },
});
