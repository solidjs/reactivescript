import { setup } from "xstate";
import {
  addCard,
  addItem,
  archiveCard,
  fetchCards,
  fetchChecklist,
  moveCard,
  renameCard,
  toggleItem,
  type Card as ApiCard,
  type Column,
  type Item as ApiItem,
} from "../api";
import {
  COLUMNS,
  applyToBoard,
  applyToItems,
  planMove,
  shownBoard,
  shownItems,
  type Board,
  type BoardCard,
  type Direction,
  type Op,
  type OpBody,
  type ShownItem,
} from "../board/model";
import { requestMachine, type Settled } from "./request";

export type ErrorKey = "move" | "add" | "archive" | "rename" | "item";

export type LoadState = { status: "loading" | "loaded" | "error"; req: number; message?: string };

/** the checklist of one card: its items as the server last gave them; a reload keeps the old items until it lands */
export type Checklist = {
  cardId: number;
  req: number;
  loading: boolean;
  items?: ShownItem[];
  error?: string;
};

export type BoardContext = {
  /** the next request number; every request and operation gets one */
  seq: number;
  loads: Record<Column, LoadState>;
  /** the server's data as of its last answer, without the operations still in the air */
  base: Board;
  /** operations in the order the user made them; accepted ones leave once they reach the front */
  ops: Op[];
  selectedId: number | null;
  /** checklists by card id; once a card has one, its counts on the board come from it */
  checklists: Record<number, Checklist>;
  errors: Partial<Record<ErrorKey, string>>;
};

export type BoardEvent =
  | { type: "RETRY"; column: Column }
  | { type: "MOVE"; id: number; direction: Direction }
  | { type: "ADD"; title: string }
  | { type: "SELECT"; id: number }
  | { type: "RENAME"; title: string }
  | { type: "ARCHIVE" }
  | { type: "TOGGLE"; itemId: number }
  | { type: "ADD_ITEM"; text: string }
  | Settled;

/** the event of one type; the setup does not narrow it for each transition */
type Ev<T extends BoardEvent["type"]> = Extract<BoardEvent, { type: T }>;

const toBoardCard = (c: ApiCard): BoardCard => ({ key: `card${c.id}`, id: c.id, title: c.title, done: c.done, total: c.total });
const toShownItem = (i: ApiItem): ShownItem => ({ key: `item${i.id}`, id: i.id, text: i.text, done: i.done });

function begin(ctx: BoardContext, body: OpBody): { req: number; ctx: BoardContext } {
  const req = ctx.seq;
  const op: Op = { ...body, req, status: "pending" };
  return { req, ctx: { ...ctx, seq: req + 1, ops: [...ctx.ops, op] } };
}

function errorKey(op: Op): ErrorKey {
  switch (op.kind) {
    case "move":
      return "move";
    case "add":
      return "add";
    case "archive":
      return "archive";
    case "rename":
      return "rename";
    default:
      return "item";
  }
}

/** moves accepted operations at the front of the queue into the base, so the base catches up with the server */
function compact(ctx: BoardContext): BoardContext {
  let base = ctx.base;
  let checklists = ctx.checklists;
  let ops = ctx.ops;
  while (ops.length > 0 && ops[0].status === "accepted") {
    const op = ops[0];
    ops = ops.slice(1);
    base = applyToBoard(base, op);
    if (op.kind === "toggle" || op.kind === "addItem") {
      const list = checklists[op.cardId];
      if (list?.items !== undefined) {
        checklists = { ...checklists, [op.cardId]: { ...list, items: applyToItems(list.items, op.cardId, op) } };
      }
    }
  }
  return { ...ctx, base, checklists, ops };
}

function settle(ctx: BoardContext, ev: Settled): BoardContext {
  // a column load
  const column = COLUMNS.find(c => ctx.loads[c].status === "loading" && ctx.loads[c].req === ev.req);
  if (column !== undefined) {
    if (ev.ok) {
      const cards = (ev.value as ApiCard[]).map(toBoardCard);
      return {
        ...ctx,
        loads: { ...ctx.loads, [column]: { status: "loaded", req: ev.req } },
        base: { ...ctx.base, [column]: cards },
      };
    }
    return { ...ctx, loads: { ...ctx.loads, [column]: { status: "error", req: ev.req, message: ev.error ?? "" } } };
  }

  // a checklist load
  const list = Object.values(ctx.checklists).find(c => c.loading && c.req === ev.req);
  if (list !== undefined) {
    const next: Checklist = ev.ok
      ? { cardId: list.cardId, req: list.req, loading: false, items: (ev.value as ApiItem[]).map(toShownItem) }
      : { cardId: list.cardId, req: list.req, loading: false, error: ev.error ?? "" };
    return { ...ctx, checklists: { ...ctx.checklists, [list.cardId]: next } };
  }

  // one of the user's operations
  const op = ctx.ops.find(o => o.req === ev.req);
  if (op === undefined) return ctx;
  if (!ev.ok) {
    return compact({
      ...ctx,
      ops: ctx.ops.filter(o => o !== op),
      errors: { ...ctx.errors, [errorKey(op)]: ev.error ?? "" },
    });
  }
  const serverId = op.kind === "add" || op.kind === "addItem" ? (ev.value as { id: number }).id : undefined;
  return compact({
    ...ctx,
    ops: ctx.ops.map((o): Op => (o === op ? { ...o, status: "accepted", serverId } : o)),
  });
}

const boardSetup = setup({
  types: {
    context: {} as BoardContext,
    events: {} as BoardEvent,
  },
  actors: { request: requestMachine },
});

/**
 * The board page. It loads the three columns when it starts and holds everything the page shows:
 * each user action becomes an operation that is shown at once and sent to the server as a request
 * actor; the answer either accepts it or takes it back out of the screen.
 */
export const boardMachine = boardSetup.createMachine({
  id: "board",
  context: {
    seq: 1,
    loads: {
      todo: { status: "loading", req: 0 },
      doing: { status: "loading", req: 0 },
      done: { status: "loading", req: 0 },
    },
    base: { todo: [], doing: [], done: [] },
    ops: [],
    selectedId: null,
    checklists: {},
    errors: {},
  },
  entry: boardSetup.assign(({ context, spawn }) => {
    let ctx = context;
    for (const column of COLUMNS) {
      const req = ctx.seq;
      spawn("request", { id: `req${req}`, input: { req, run: () => fetchCards(column) } });
      ctx = { ...ctx, seq: req + 1, loads: { ...ctx.loads, [column]: { status: "loading", req } } };
    }
    return ctx;
  }),
  on: {
    RETRY: {
      guard: ({ context, event: raw }) => context.loads[(raw as Ev<"RETRY">).column].status === "error",
      actions: boardSetup.assign(({ context, event: raw, spawn }) => {
        const column = (raw as Ev<"RETRY">).column;
        const req = context.seq;
        spawn("request", { id: `req${req}`, input: { req, run: () => fetchCards(column) } });
        return { ...context, seq: req + 1, loads: { ...context.loads, [column]: { status: "loading", req } } };
      }),
    },

    MOVE: {
      guard: ({ context, event: raw }) => {
        const event = raw as Ev<"MOVE">;
        const loaded = (c: Column) => context.loads[c].status === "loaded";
        return planMove(shownBoard(context.base, context.ops), loaded, event.id, event.direction) !== null;
      },
      actions: boardSetup.assign(({ context, event: raw, spawn }) => {
        const event = raw as Ev<"MOVE">;
        const loaded = (c: Column) => context.loads[c].status === "loaded";
        const plan = planMove(shownBoard(context.base, context.ops), loaded, event.id, event.direction);
        if (plan === null) return context;
        const id = event.id;
        const { column, index } = plan;
        const { req, ctx } = begin(context, { kind: "move", id, column, index });
        spawn("request", { id: `req${req}`, input: { req, run: () => moveCard(id, column, index) } });
        return { ...ctx, errors: { ...ctx.errors, move: undefined } };
      }),
    },

    ADD: {
      guard: ({ context, event: raw }) => context.loads.todo.status === "loaded" && (raw as Ev<"ADD">).title.trim() !== "",
      actions: boardSetup.assign(({ context, event: raw, spawn }) => {
        const title = (raw as Ev<"ADD">).title.trim();
        const { req, ctx } = begin(context, { kind: "add", column: "todo", title });
        spawn("request", { id: `req${req}`, input: { req, run: () => addCard("todo", title) } });
        return { ...ctx, errors: { ...ctx.errors, add: undefined } };
      }),
    },

    SELECT: {
      guard: ({ context, event: raw }) => context.selectedId !== (raw as Ev<"SELECT">).id,
      actions: boardSetup.assign(({ context, event: raw, spawn }) => {
        const id = (raw as Ev<"SELECT">).id;
        const req = context.seq;
        spawn("request", { id: `req${req}`, input: { req, run: () => fetchChecklist(id) } });
        return {
          ...context,
          seq: req + 1,
          selectedId: id,
          // a reload keeps the items it had, so the counts on the board do not flicker
          checklists: {
            ...context.checklists,
            [id]: { cardId: id, req, loading: true, items: context.checklists[id]?.items },
          },
          errors: { ...context.errors, rename: undefined, item: undefined },
        };
      }),
    },

    RENAME: {
      guard: ({ context, event: raw }) => context.selectedId !== null && (raw as Ev<"RENAME">).title.trim() !== "",
      actions: boardSetup.assign(({ context, event: raw, spawn }) => {
        const id = context.selectedId;
        if (id === null) return context;
        const title = (raw as Ev<"RENAME">).title.trim();
        const { req, ctx } = begin(context, { kind: "rename", id, title });
        spawn("request", { id: `req${req}`, input: { req, run: () => renameCard(id, title) } });
        return { ...ctx, errors: { ...ctx.errors, rename: undefined } };
      }),
    },

    ARCHIVE: {
      actions: boardSetup.assign(({ context, spawn }) => {
        const id = context.selectedId;
        if (id === null) return context;
        const { req, ctx } = begin(context, { kind: "archive", id });
        spawn("request", { id: `req${req}`, input: { req, run: () => archiveCard(id) } });
        return {
          ...ctx,
          selectedId: null,
          errors: { ...ctx.errors, archive: undefined, rename: undefined, item: undefined },
        };
      }),
    },

    TOGGLE: {
      actions: boardSetup.assign(({ context, event: raw, spawn }) => {
        const itemId = (raw as Ev<"TOGGLE">).itemId;
        const cardId = context.selectedId;
        const list = cardId === null ? undefined : context.checklists[cardId];
        if (cardId === null || list === undefined || list.loading || list.items === undefined) return context;
        const item = shownItems(list.items, cardId, context.ops).find(i => i.id === itemId);
        if (item === undefined || item.id === null) return context;
        const to = !item.done;
        const { req, ctx } = begin(context, { kind: "toggle", cardId, itemId, to });
        spawn("request", { id: `req${req}`, input: { req, run: () => toggleItem(cardId, itemId, to) } });
        return { ...ctx, errors: { ...ctx.errors, item: undefined } };
      }),
    },

    ADD_ITEM: {
      actions: boardSetup.assign(({ context, event: raw, spawn }) => {
        const text = (raw as Ev<"ADD_ITEM">).text.trim();
        const cardId = context.selectedId;
        const list = cardId === null ? undefined : context.checklists[cardId];
        if (cardId === null || list === undefined || list.loading || list.items === undefined || text === "") return context;
        const { req, ctx } = begin(context, { kind: "addItem", cardId, text });
        spawn("request", { id: `req${req}`, input: { req, run: () => addItem(cardId, text) } });
        return { ...ctx, errors: { ...ctx.errors, item: undefined } };
      }),
    },

    settled: {
      actions: boardSetup.assign(({ context, event }) => settle(context, event as Settled)),
    },
  },
});
