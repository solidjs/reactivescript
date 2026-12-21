import type { Card as ApiCard } from "./api";

export type Column = "todo" | "doing" | "done";
export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const LABEL: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

/** A card on the board. `id` is null while the server has not yet answered an add. */
export type BoardCard = { key: string; id: number | null; title: string; done: number; total: number };

export type ColumnState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; cards: BoardCard[] };

export type BoardState = {
  columns: Record<Column, ColumnState>;
  attempts: Record<Column, number>;
  selected: number | null;
  moveError: string | null;
  addError: string | null;
  archiveError: string | null;
  renameError: string | null;
  itemError: string | null;
};

export const initialBoard: BoardState = {
  columns: { todo: { status: "loading" }, doing: { status: "loading" }, done: { status: "loading" } },
  attempts: { todo: 0, doing: 0, done: 0 },
  selected: null,
  moveError: null,
  addError: null,
  archiveError: null,
  renameError: null,
  itemError: null,
};

export function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function toBoardCard(c: ApiCard): BoardCard {
  return { key: `s${c.id}`, id: c.id, title: c.title, done: c.done, total: c.total };
}

export type Action =
  | { type: "retry"; column: Column }
  | { type: "loaded"; column: Column; cards: BoardCard[] }
  | { type: "loadFailed"; column: Column; message: string }
  | { type: "select"; id: number }
  | { type: "move"; id: number; to: Column; toIndex: number }
  | { type: "moveDeclined"; id: number; card: BoardCard; from: Column; fromIndex: number; message: string }
  | { type: "addStart"; key: string; title: string }
  | { type: "addAccepted"; key: string; id: number }
  | { type: "addDeclined"; key: string; message: string }
  | { type: "renameStart"; id: number; title: string }
  | { type: "renameDeclined"; id: number; previous: string; message: string }
  | { type: "archiveStart"; id: number }
  | { type: "archiveDeclined"; id: number; card: BoardCard; column: Column; index: number; message: string }
  | { type: "count"; id: number; doneDelta: number; totalDelta: number }
  | { type: "clearItemError" }
  | { type: "itemError"; id: number; message: string };

type Cols = Record<Column, ColumnState>;

function setColumn(cols: Cols, column: Column, state: ColumnState): Cols {
  const next = { ...cols };
  next[column] = state;
  return next;
}

function bump(attempts: Record<Column, number>, column: Column): Record<Column, number> {
  const next = { ...attempts };
  next[column] += 1;
  return next;
}

/** applies `fn` to every column that has loaded; columns still loading or failed are left alone */
function mapCards(cols: Cols, fn: (cards: BoardCard[]) => BoardCard[]): Cols {
  const next = { ...cols };
  for (const column of COLUMNS) {
    const c = cols[column];
    if (c.status === "ready") next[column] = { status: "ready", cards: fn(c.cards) };
  }
  return next;
}

export function locate(cols: Cols, id: number): { card: BoardCard; column: Column; index: number } | null {
  for (const column of COLUMNS) {
    const c = cols[column];
    if (c.status !== "ready") continue;
    const index = c.cards.findIndex(card => card.id === id);
    if (index >= 0) return { card: c.cards[index], column, index };
  }
  return null;
}

function without(cols: Cols, id: number): Cols {
  return mapCards(cols, cards => cards.filter(c => c.id !== id));
}

/** inserts at `index` (clamped); a column that has not loaded is left alone */
function insertInto(cols: Cols, column: Column, index: number, card: BoardCard): Cols {
  const c = cols[column];
  if (c.status !== "ready") return cols;
  const cards = [...c.cards];
  cards.splice(Math.max(0, Math.min(index, cards.length)), 0, card);
  return setColumn(cols, column, { status: "ready", cards });
}

/**
 * The board's state. Every server answer that declines a write undoes the local change
 * here, so the screen follows the server again. Errors about the selected card are only
 * kept while that card stays selected.
 */
export function reduce(s: BoardState, a: Action): BoardState {
  switch (a.type) {
    case "retry":
      return { ...s, columns: setColumn(s.columns, a.column, { status: "loading" }), attempts: bump(s.attempts, a.column) };
    case "loaded":
      return { ...s, columns: setColumn(s.columns, a.column, { status: "ready", cards: a.cards }) };
    case "loadFailed":
      return { ...s, columns: setColumn(s.columns, a.column, { status: "error", message: a.message }) };
    case "select":
      return { ...s, selected: a.id, renameError: null, itemError: null };
    case "move": {
      const found = locate(s.columns, a.id);
      if (found === null || s.columns[a.to].status !== "ready") return { ...s, moveError: null };
      return { ...s, columns: insertInto(without(s.columns, a.id), a.to, a.toIndex, found.card), moveError: null };
    }
    case "moveDeclined": {
      const current = locate(s.columns, a.id)?.card ?? a.card;
      return { ...s, columns: insertInto(without(s.columns, a.id), a.from, a.fromIndex, current), moveError: a.message };
    }
    case "addStart":
      return {
        ...s,
        columns: insertInto(s.columns, "todo", Infinity, { key: a.key, id: null, title: a.title, done: 0, total: 0 }),
        addError: null,
      };
    case "addAccepted":
      return { ...s, columns: mapCards(s.columns, cards => cards.map(c => (c.key === a.key ? { ...c, id: a.id } : c))) };
    case "addDeclined":
      return {
        ...s,
        columns: mapCards(s.columns, cards => cards.filter(c => c.key !== a.key)),
        addError: a.message,
      };
    case "renameStart":
      return {
        ...s,
        columns: mapCards(s.columns, cards => cards.map(c => (c.id === a.id ? { ...c, title: a.title } : c))),
        renameError: null,
      };
    case "renameDeclined":
      return {
        ...s,
        columns: mapCards(s.columns, cards => cards.map(c => (c.id === a.id ? { ...c, title: a.previous } : c))),
        renameError: s.selected === a.id ? a.message : s.renameError,
      };
    case "archiveStart":
      return {
        ...s,
        columns: without(s.columns, a.id),
        selected: null,
        archiveError: null,
        renameError: null,
        itemError: null,
      };
    case "archiveDeclined":
      return {
        ...s,
        columns: insertInto(without(s.columns, a.id), a.column, a.index, a.card),
        archiveError: a.message,
      };
    case "count":
      return {
        ...s,
        columns: mapCards(s.columns, cards =>
          cards.map(c => (c.id === a.id ? { ...c, done: c.done + a.doneDelta, total: c.total + a.totalDelta } : c)),
        ),
      };
    case "clearItemError":
      return { ...s, itemError: null };
    case "itemError":
      return { ...s, itemError: s.selected === a.id ? a.message : s.itemError };
  }
}
