import { assign, enqueueActions, fromPromise, setup } from "xstate";
import * as api from "./api.js";
import type { Card as ApiCard, Item as ApiItem } from "./api.js";
import {
  apply,
  messageOf,
  moveTarget,
  project,
  shownCards,
  wipBlocked,
  type Card,
  type Column,
  type Data,
  type Dir,
  type Item,
  type Op,
  type OpBody,
} from "./model";

export type ErrorKey = "move" | "add" | "rename" | "item" | "archive";

export type Checklist = {
  seq: number;
  cardId: number;
  status: "loading" | "ready" | "failed";
  message?: string;
} | null;

export type BoardContext = {
  /** server-confirmed cards and checklists */
  data: Data;
  /** operations started and not yet folded into `data`, oldest first */
  ops: Op[];
  nextOp: number;
  loaded: Record<Column, boolean>;
  colError: Partial<Record<Column, string>>;
  selected: number | null;
  checklist: Checklist;
  errors: Partial<Record<ErrorKey, string>>;
};

type DoneEv = { type: string; actorId: string; output: unknown };
type ErrEv = { type: string; actorId: string; error: unknown };

export type BoardEvent =
  | { type: "SELECT"; id: number }
  | { type: "MOVE"; id: number; dir: Dir }
  | { type: "ADD"; title: string }
  | { type: "RENAME"; title: string }
  | { type: "ARCHIVE" }
  | { type: "TOGGLE_ITEM"; itemId: number; done: boolean }
  | { type: "ADD_ITEM"; text: string }
  | { type: "RETRY"; column: Column }
  | { type: `xstate.done.actor.${string}`; actorId: string; output: unknown }
  | { type: `xstate.error.actor.${string}`; actorId: string; error: unknown };

const opKey = (opId: number) => `op:${opId}`;
const checklistKey = (seq: number) => `checklist:${seq}`;
const isOp = (e: unknown) => (e as DoneEv).actorId.startsWith("op:");
const isChecklist = (e: unknown) => (e as DoneEv).actorId.startsWith("checklist:");

const fetchColumn = fromPromise<{ column: Column; cards: ApiCard[] }, { column: Column }>(async ({ input }) => ({
  column: input.column,
  cards: await api.fetchCards(input.column),
}));

const fetchChecklist = fromPromise<ApiItem[], { id: number }>(({ input }) => api.fetchChecklist(input.id));

/** One server request per started operation: the operation's own body is the request. */
const runOp = fromPromise<{ id?: number }, { body: OpBody }>(async ({ input }) => {
  const b = input.body;
  switch (b.kind) {
    case "move":
      return api.moveCard(b.id, b.column, b.index);
    case "rename":
      return api.renameCard(b.id, b.title);
    case "archive":
      return api.archiveCard(b.id);
    case "add":
      return api.addCard("todo", b.title);
    case "toggle":
      return api.toggleItem(b.cardId, b.itemId, b.done);
    case "addItem":
      return api.addItem(b.cardId, b.text);
  }
});

function errorKey(b: OpBody): ErrorKey {
  switch (b.kind) {
    case "move":
      return "move";
    case "add":
      return "add";
    case "rename":
      return "rename";
    case "archive":
      return "archive";
    case "toggle":
    case "addItem":
      return "item";
  }
}

/** Folds the accepted operations at the front of the list into the confirmed data. */
function fold(data: Data, ops: Op[]): Pick<BoardContext, "data" | "ops"> {
  let d = data;
  let i = 0;
  while (i < ops.length && ops[i].accepted) {
    d = apply(d, ops[i]);
    i++;
  }
  return { data: { ...d, cards: d.cards.filter(c => !c.hidden) }, ops: ops.slice(i) };
}

function queue(ctx: BoardContext, body: OpBody): Partial<BoardContext> {
  return {
    nextOp: ctx.nextOp + 1,
    ops: [...ctx.ops, { opId: ctx.nextOp, body, accepted: false, resultId: null }],
  };
}

function planMove(ctx: BoardContext, id: number, dir: Dir) {
  const cards = shownCards(project(ctx.data, ctx.ops));
  const target = moveTarget(cards, id, dir);
  if (!target || !ctx.loaded[target.column] || wipBlocked(cards, id, target)) return null;
  return target;
}

function loadColumn(ctx: BoardContext, out: { column: Column; cards: ApiCard[] }): Partial<BoardContext> {
  const cards: Card[] = out.cards.map(c => ({
    key: `c${c.id}`,
    id: c.id,
    title: c.title,
    column: out.column,
    done: c.done,
    total: c.total,
    hidden: false,
  }));
  return {
    data: { ...ctx.data, cards: [...ctx.data.cards.filter(c => c.column !== out.column), ...cards] },
    loaded: { ...ctx.loaded, [out.column]: true },
  };
}

function settle(ctx: BoardContext, e: DoneEv): Partial<BoardContext> {
  const opId = Number(e.actorId.slice("op:".length));
  const out = e.output as { id?: number } | undefined;
  const ops = ctx.ops.map(o =>
    o.opId !== opId
      ? o
      : {
          ...o,
          accepted: true,
          resultId: o.body.kind === "add" || o.body.kind === "addItem" ? (out?.id ?? null) : null,
        },
  );
  return fold(ctx.data, ops);
}

function declined(ctx: BoardContext, e: ErrEv): Partial<BoardContext> {
  const opId = Number(e.actorId.slice("op:".length));
  const op = ctx.ops.find(o => o.opId === opId);
  if (!op) return {};
  const errors = { ...ctx.errors };
  errors[errorKey(op.body)] = messageOf(e.error);
  return { ...fold(ctx.data, ctx.ops.filter(o => o.opId !== opId)), errors };
}

function checklistLoaded(ctx: BoardContext, e: DoneEv): Partial<BoardContext> {
  const seq = Number(e.actorId.slice("checklist:".length));
  const cl = ctx.checklist;
  if (!cl || cl.seq !== seq || cl.status !== "loading") return {};
  const list: Item[] = (e.output as ApiItem[]).map(i => ({ key: `i${i.id}`, id: i.id, text: i.text, done: i.done }));
  return {
    checklist: { ...cl, status: "ready" },
    data: { ...ctx.data, items: { ...ctx.data.items, [cl.cardId]: list } },
  };
}

function checklistFailed(ctx: BoardContext, e: ErrEv): Partial<BoardContext> {
  const seq = Number(e.actorId.slice("checklist:".length));
  const cl = ctx.checklist;
  if (!cl || cl.seq !== seq || cl.status !== "loading") return {};
  return { checklist: { ...cl, status: "failed", message: messageOf(e.error) } };
}

function failColumn(ctx: BoardContext, column: Column, error: unknown): Partial<BoardContext> {
  return { colError: { ...ctx.colError, [column]: messageOf(error) } };
}

export const boardMachine = setup({
  types: {
    context: {} as BoardContext,
    events: {} as BoardEvent,
  },
  actors: { fetchColumn, fetchChecklist, runOp },
}).createMachine({
  id: "board",
  type: "parallel",
  context: {
    data: { cards: [], items: {} },
    ops: [],
    nextOp: 1,
    loaded: { todo: false, doing: false, done: false },
    colError: {},
    selected: null,
    checklist: null,
    errors: {},
  },
  states: {
    todo: {
      initial: "loading",
      states: {
        loading: {
          invoke: {
            src: "fetchColumn",
            input: { column: "todo" as const },
            onDone: { target: "ready", actions: assign(({ context, event }) => loadColumn(context, event.output)) },
            onError: {
              target: "failed",
              actions: assign(({ context, event }) => failColumn(context, "todo", event.error)),
            },
          },
        },
        ready: {},
        failed: { on: { RETRY: { target: "loading", guard: ({ event }) => event.column === "todo" } } },
      },
    },
    doing: {
      initial: "loading",
      states: {
        loading: {
          invoke: {
            src: "fetchColumn",
            input: { column: "doing" as const },
            onDone: { target: "ready", actions: assign(({ context, event }) => loadColumn(context, event.output)) },
            onError: {
              target: "failed",
              actions: assign(({ context, event }) => failColumn(context, "doing", event.error)),
            },
          },
        },
        ready: {},
        failed: { on: { RETRY: { target: "loading", guard: ({ event }) => event.column === "doing" } } },
      },
    },
    done: {
      initial: "loading",
      states: {
        loading: {
          invoke: {
            src: "fetchColumn",
            input: { column: "done" as const },
            onDone: { target: "ready", actions: assign(({ context, event }) => loadColumn(context, event.output)) },
            onError: {
              target: "failed",
              actions: assign(({ context, event }) => failColumn(context, "done", event.error)),
            },
          },
        },
        ready: {},
        failed: { on: { RETRY: { target: "loading", guard: ({ event }) => event.column === "done" } } },
      },
    },
  },
  on: {
    SELECT: {
      guard: ({ context, event }) => context.selected !== event.id,
      actions: [
        enqueueActions(({ context, enqueue }) => {
          if (context.checklist) enqueue.stopChild(checklistKey(context.checklist.seq));
        }),
        assign(({ context, event, spawn }) => {
          const seq = context.nextOp;
          spawn("fetchChecklist", { id: checklistKey(seq), input: { id: event.id } });
          return {
            nextOp: seq + 1,
            selected: event.id,
            checklist: { seq, cardId: event.id, status: "loading" },
            errors: { ...context.errors, rename: undefined, item: undefined },
          };
        }),
      ],
    },

    MOVE: {
      guard: ({ context, event }) => planMove(context, event.id, event.dir) !== null,
      actions: assign(({ context, event, spawn }) => {
        const target = planMove(context, event.id, event.dir);
        if (!target) return {};
        const body: OpBody = { kind: "move", id: event.id, column: target.column, index: target.index };
        spawn("runOp", { id: opKey(context.nextOp), input: { body } });
        return { ...queue(context, body), errors: { ...context.errors, move: undefined } };
      }),
    },

    ADD: {
      guard: ({ context, event }) => context.loaded.todo && event.title.trim() !== "",
      actions: assign(({ context, event, spawn }) => {
        const body: OpBody = { kind: "add", title: event.title.trim() };
        spawn("runOp", { id: opKey(context.nextOp), input: { body } });
        return { ...queue(context, body), errors: { ...context.errors, add: undefined } };
      }),
    },

    RENAME: {
      guard: ({ context, event }) => context.selected !== null && event.title.trim() !== "",
      actions: assign(({ context, event, spawn }) => {
        if (context.selected === null) return {};
        const body: OpBody = { kind: "rename", id: context.selected, title: event.title.trim() };
        spawn("runOp", { id: opKey(context.nextOp), input: { body } });
        return { ...queue(context, body), errors: { ...context.errors, rename: undefined } };
      }),
    },

    ARCHIVE: {
      guard: ({ context }) => context.selected !== null,
      actions: [
        enqueueActions(({ context, enqueue }) => {
          if (context.checklist) enqueue.stopChild(checklistKey(context.checklist.seq));
        }),
        assign(({ context, spawn }) => {
          if (context.selected === null) return {};
          const body: OpBody = { kind: "archive", id: context.selected };
          spawn("runOp", { id: opKey(context.nextOp), input: { body } });
          return {
            ...queue(context, body),
            selected: null,
            checklist: null,
            errors: { ...context.errors, archive: undefined },
          };
        }),
      ],
    },

    TOGGLE_ITEM: {
      guard: ({ context }) => context.selected !== null && context.checklist?.status === "ready",
      actions: assign(({ context, event, spawn }) => {
        if (context.selected === null) return {};
        const body: OpBody = { kind: "toggle", cardId: context.selected, itemId: event.itemId, done: event.done };
        spawn("runOp", { id: opKey(context.nextOp), input: { body } });
        return { ...queue(context, body), errors: { ...context.errors, item: undefined } };
      }),
    },

    ADD_ITEM: {
      guard: ({ context, event }) =>
        context.selected !== null && context.checklist?.status === "ready" && event.text.trim() !== "",
      actions: assign(({ context, event, spawn }) => {
        if (context.selected === null) return {};
        const body: OpBody = { kind: "addItem", cardId: context.selected, text: event.text.trim() };
        spawn("runOp", { id: opKey(context.nextOp), input: { body } });
        return { ...queue(context, body), errors: { ...context.errors, item: undefined } };
      }),
    },

    "xstate.done.actor.*": [
      { guard: ({ event }) => isOp(event), actions: assign(({ context, event }) => settle(context, event as DoneEv)) },
      {
        guard: ({ event }) => isChecklist(event),
        actions: assign(({ context, event }) => checklistLoaded(context, event as DoneEv)),
      },
    ],
    "xstate.error.actor.*": [
      {
        guard: ({ event }) => isOp(event),
        actions: assign(({ context, event }) => declined(context, event as ErrEv)),
      },
      {
        guard: ({ event }) => isChecklist(event),
        actions: assign(({ context, event }) => checklistFailed(context, event as ErrEv)),
      },
    ],
  },
});
