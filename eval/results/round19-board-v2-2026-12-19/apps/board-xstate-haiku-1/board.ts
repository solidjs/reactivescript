import { assign, setup } from "xstate";
import type { Card, Item } from "./api";
import { COLUMNS, WIP_LIMIT, issue, requestMachine } from "./requests";
import type { Column, Meta, Queue, Settled } from "./requests";

export type LoadState = { state: "loading" } | { state: "ready" } | { state: "failed"; message: string };

/** A card as the board shows it. `id` is null while its add is still in the air. */
export type BoardCard = { key: string; id: number | null; title: string; done: number; total: number };
export type Board = Record<Column, BoardCard[]>;

export type ItemView = { key: string; id: number | null; text: string; done: boolean };

export type ChecklistState = { requestId: number | null } & (
  | { status: "loading" }
  | { status: "ready"; items: Item[] }
  | { status: "error"; message: string }
);

export interface BoardErrors {
  move: string | null;
  add: string | null;
  rename: string | null;
  item: string | null;
  archive: string | null;
}

/**
 * `board` and `checklists` hold what the server last confirmed. Ops in `ops` are the changes
 * still waiting for an answer; the screen shows the confirmed data with those ops applied, so a
 * declined op simply stops being applied and the screen goes back to how it was.
 */
export interface BoardContext extends Queue {
  columns: Record<Column, LoadState>;
  board: Board;
  checklists: Partial<Record<number, ChecklistState>>;
  selectedId: number | null;
  errors: BoardErrors;
}

export type BoardEvent =
  | { type: "retry"; column: Column }
  | { type: "select"; cardId: number }
  | { type: "move"; cardId: number; to: Column; index: number }
  | { type: "add"; title: string }
  | { type: "rename"; cardId: number; title: string }
  | { type: "archive"; cardId: number }
  | { type: "toggle"; cardId: number; itemId: number; done: boolean }
  | { type: "addItem"; cardId: number; text: string }
  | Settled;

const LOADING: LoadState = { state: "loading" };
const READY: LoadState = { state: "ready" };
const NO_ERRORS: BoardErrors = { move: null, add: null, rename: null, item: null, archive: null };
const EMPTY_BOARD: Board = { todo: [], doing: [], done: [] };

function withColumn<T>(record: Record<Column, T>, column: Column, value: T): Record<Column, T> {
  return { ...record, [column]: value };
}

function mapColumns(board: Board, f: (cards: BoardCard[]) => BoardCard[]): Board {
  return { todo: f(board.todo), doing: f(board.doing), done: f(board.done) };
}

function toBoardCard(card: Card): BoardCard {
  return { key: `c${card.id}`, id: card.id, title: card.title, done: card.done, total: card.total };
}

export function findCard(board: Board, id: number): { card: BoardCard; column: Column } | null {
  for (const column of COLUMNS) {
    const card = board[column].find((c) => c.id === id);
    if (card) return { card, column };
  }
  return null;
}

export function moveIn(board: Board, id: number, to: Column, index: number): Board {
  const found = findCard(board, id);
  if (!found) return board;
  const without = withColumn(board, found.column, board[found.column].filter((c) => c.id !== id));
  const target = without[to];
  const at = Math.max(0, Math.min(index, target.length));
  return withColumn(without, to, [...target.slice(0, at), found.card, ...target.slice(at)]);
}

export function viewItems(ctx: BoardContext, cardId: number): ItemView[] {
  const cl = ctx.checklists[cardId];
  if (!cl || cl.status !== "ready") return [];
  let items: ItemView[] = cl.items.map((i) => ({ key: `i${i.id}`, id: i.id, text: i.text, done: i.done }));
  for (const op of ctx.ops) {
    const meta = op.meta;
    if (meta.kind === "toggle" && meta.cardId === cardId) {
      items = items.map((i) => (i.id === meta.itemId ? { ...i, done: meta.done } : i));
    } else if (meta.kind === "addItem" && meta.cardId === cardId) {
      items = [...items, { key: `p${op.id}`, id: null, text: meta.text, done: false }];
    }
  }
  return items;
}

/** The board as the screen shows it: confirmed data with the ops still in the air applied. */
export function viewBoard(ctx: BoardContext): Board {
  let board = ctx.board;
  for (const op of ctx.ops) {
    const meta = op.meta;
    switch (meta.kind) {
      case "move":
        board = moveIn(board, meta.cardId, meta.to, meta.index);
        break;
      case "add":
        board = withColumn(board, "todo", [
          ...board.todo,
          { key: `p${op.id}`, id: null, title: meta.title, done: 0, total: 0 },
        ]);
        break;
      case "rename":
        board = mapColumns(board, (cards) =>
          cards.map((c) => (c.id === meta.cardId ? { ...c, title: meta.title } : c)),
        );
        break;
      case "archive":
        board = mapColumns(board, (cards) => cards.filter((c) => c.id !== meta.cardId));
        break;
      default:
        break;
    }
  }
  // A card whose checklist is known counts its items as they are on screen, pending toggles and adds included.
  return mapColumns(board, (cards) =>
    cards.map((card) => {
      if (card.id === null) return card;
      const cl = ctx.checklists[card.id];
      if (!cl || cl.status !== "ready") return card;
      const items = viewItems(ctx, card.id);
      return { ...card, done: items.filter((i) => i.done).length, total: items.length };
    }),
  );
}

function settle(ctx: BoardContext, event: Settled): Partial<BoardContext> {
  const op = ctx.ops.find((o) => o.id === event.opId);
  if (!op) return {};
  const ops = ctx.ops.filter((o) => o.id !== event.opId);
  const meta: Meta = op.meta;
  switch (meta.kind) {
    case "loadColumn": {
      if (!event.ok) {
        const failed: LoadState = { state: "failed", message: event.message };
        return { ops, columns: withColumn(ctx.columns, meta.column, failed) };
      }
      const cards = (event.output as Card[]).map(toBoardCard);
      return {
        ops,
        columns: withColumn(ctx.columns, meta.column, READY),
        board: withColumn(ctx.board, meta.column, cards),
      };
    }
    case "loadChecklist": {
      const current = ctx.checklists[meta.cardId];
      if (!current || current.requestId !== op.id) return { ops };
      const state: ChecklistState = event.ok
        ? { requestId: null, status: "ready", items: event.output as Item[] }
        : { requestId: null, status: "error", message: event.message };
      return { ops, checklists: { ...ctx.checklists, [meta.cardId]: state } };
    }
    case "move":
      if (!event.ok) return { ops, errors: { ...ctx.errors, move: event.message } };
      return { ops, board: moveIn(ctx.board, meta.cardId, meta.to, meta.index) };
    case "add": {
      if (!event.ok) return { ops, errors: { ...ctx.errors, add: event.message } };
      const created = event.output as { id: number };
      const card: BoardCard = { key: `c${created.id}`, id: created.id, title: meta.title, done: 0, total: 0 };
      return { ops, board: withColumn(ctx.board, "todo", [...ctx.board.todo, card]) };
    }
    case "rename":
      if (!event.ok) return { ops, errors: { ...ctx.errors, rename: event.message } };
      return {
        ops,
        board: mapColumns(ctx.board, (cards) =>
          cards.map((c) => (c.id === meta.cardId ? { ...c, title: meta.title } : c)),
        ),
      };
    case "archive":
      if (!event.ok) return { ops, errors: { ...ctx.errors, archive: event.message } };
      return { ops, board: mapColumns(ctx.board, (cards) => cards.filter((c) => c.id !== meta.cardId)) };
    case "toggle": {
      if (!event.ok) return { ops, errors: { ...ctx.errors, item: event.message } };
      const cl = ctx.checklists[meta.cardId];
      if (!cl || cl.status !== "ready") return { ops };
      const items = cl.items.map((i) => (i.id === meta.itemId ? { ...i, done: meta.done } : i));
      const state: ChecklistState = { requestId: cl.requestId, status: "ready", items };
      return { ops, checklists: { ...ctx.checklists, [meta.cardId]: state } };
    }
    case "addItem": {
      if (!event.ok) return { ops, errors: { ...ctx.errors, item: event.message } };
      const cl = ctx.checklists[meta.cardId];
      if (!cl || cl.status !== "ready") return { ops };
      const created = event.output as Item;
      const state: ChecklistState = { requestId: cl.requestId, status: "ready", items: [...cl.items, created] };
      return { ops, checklists: { ...ctx.checklists, [meta.cardId]: state } };
    }
    default:
      return { ops };
  }
}

export const boardMachine = setup({
  types: {
    context: {} as BoardContext,
    events: {} as BoardEvent,
  },
  actors: { request: requestMachine },
}).createMachine({
  id: "board",
  context: {
    nextId: 1,
    ops: [],
    columns: { todo: LOADING, doing: LOADING, done: LOADING },
    board: EMPTY_BOARD,
    checklists: {},
    selectedId: null,
    errors: NO_ERRORS,
  },
  // The page loads its three columns when it opens.
  entry: assign(({ context, spawn }) => {
    let next = context;
    for (const column of COLUMNS) {
      next = issue(next, (input) => { spawn("request", { input }); }, { kind: "loadColumn", column });
    }
    return next;
  }),
  on: {
    retry: {
      actions: assign(({ context, event, spawn }) => {
        if (context.columns[event.column].state !== "failed") return {};
        const next = { ...context, columns: withColumn(context.columns, event.column, LOADING) };
        return issue(next, (input) => { spawn("request", { input }); }, { kind: "loadColumn", column: event.column });
      }),
    },
    select: {
      actions: assign(({ context, event, spawn }) => {
        if (event.cardId === context.selectedId) return {};
        const base: BoardContext = {
          ...context,
          selectedId: event.cardId,
          errors: { ...context.errors, rename: null, item: null },
        };
        const cl = context.checklists[event.cardId];
        if (cl && cl.status === "loading") return base;
        // A checklist already shown stays on screen while it is refreshed.
        const requestId = base.nextId;
        const state: ChecklistState =
          cl && cl.status === "ready"
            ? { requestId, status: "ready", items: cl.items }
            : { requestId, status: "loading" };
        const withList: BoardContext = { ...base, checklists: { ...base.checklists, [event.cardId]: state } };
        return issue(withList, (input) => { spawn("request", { input }); }, { kind: "loadChecklist", cardId: event.cardId });
      }),
    },
    move: {
      actions: assign(({ context, event, spawn }) => {
        const view = viewBoard(context);
        const found = findCard(view, event.cardId);
        if (!found || context.columns[event.to].state !== "ready") return {};
        if (event.to === "doing" && found.column !== "doing" && view.doing.length >= WIP_LIMIT) return {};
        const next = { ...context, errors: { ...context.errors, move: null } };
        return issue(next, (input) => { spawn("request", { input }); }, {
          kind: "move",
          cardId: event.cardId,
          to: event.to,
          index: event.index,
        });
      }),
    },
    add: {
      actions: assign(({ context, event, spawn }) => {
        const title = event.title.trim();
        if (!title || context.columns.todo.state !== "ready") return {};
        const next = { ...context, errors: { ...context.errors, add: null } };
        return issue(next, (input) => { spawn("request", { input }); }, { kind: "add", title });
      }),
    },
    rename: {
      actions: assign(({ context, event, spawn }) => {
        const title = event.title.trim();
        if (!title || !findCard(viewBoard(context), event.cardId)) return {};
        const next = { ...context, errors: { ...context.errors, rename: null } };
        return issue(next, (input) => { spawn("request", { input }); }, {
          kind: "rename",
          cardId: event.cardId,
          title,
        });
      }),
    },
    archive: {
      actions: assign(({ context, event, spawn }) => {
        if (!findCard(viewBoard(context), event.cardId)) return {};
        const next: BoardContext = {
          ...context,
          selectedId: context.selectedId === event.cardId ? null : context.selectedId,
          errors: { ...context.errors, archive: null },
        };
        return issue(next, (input) => { spawn("request", { input }); }, { kind: "archive", cardId: event.cardId });
      }),
    },
    toggle: {
      actions: assign(({ context, event, spawn }) => {
        const cl = context.checklists[event.cardId];
        if (!cl || cl.status !== "ready") return {};
        const next = { ...context, errors: { ...context.errors, item: null } };
        return issue(next, (input) => { spawn("request", { input }); }, {
          kind: "toggle",
          cardId: event.cardId,
          itemId: event.itemId,
          done: event.done,
        });
      }),
    },
    addItem: {
      actions: assign(({ context, event, spawn }) => {
        const text = event.text.trim();
        const cl = context.checklists[event.cardId];
        if (!text || !cl || cl.status !== "ready") return {};
        const next = { ...context, errors: { ...context.errors, item: null } };
        return issue(next, (input) => { spawn("request", { input }); }, {
          kind: "addItem",
          cardId: event.cardId,
          text,
        });
      }),
    },
    settled: {
      actions: assign(({ context, event }) => settle(context, event)),
    },
  },
});
