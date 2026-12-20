import type { Card, Column } from "./api.js";

export const COLUMNS: Column[] = ["todo", "doing", "done"];
export const COLUMN_NAME: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const DOING_LIMIT = 3;

/** a card as the board shows it; `id` is null while the server has not yet answered an add */
export type LocalCard = { key: string; id: number | null; title: string; done: number; total: number };
export type ColState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; cards: LocalCard[] };
export type Cols = Record<Column, ColState>;
export type Located = { column: Column; index: number; card: LocalCard };

export type Board = {
  cols: Cols;
  selected: number | null;
  moveError: string | null;
  addError: string | null;
  archiveError: string | null;
};

export type Action =
  | { type: "loading"; column: Column }
  | { type: "loaded"; column: Column; cards: Card[] }
  | { type: "failed"; column: Column; message: string }
  | { type: "select"; id: number }
  | { type: "move"; id: number; column: Column; index: number }
  | { type: "moveBack"; id: number; column: Column; index: number; message: string }
  | { type: "addStart"; key: string; title: string }
  | { type: "addAccepted"; key: string; id: number }
  | { type: "addDeclined"; key: string; message: string }
  | { type: "rename"; id: number; title: string }
  | { type: "counts"; id: number; done?: number; total?: number }
  | { type: "archive"; id: number }
  | { type: "archiveBack"; card: LocalCard; column: Column; index: number; message: string };

export const initialBoard: Board = {
  cols: { todo: { status: "loading" }, doing: { status: "loading" }, done: { status: "loading" } },
  selected: null,
  moveError: null,
  addError: null,
  archiveError: null,
};

export const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

let keySeq = 0;
/** a key for a locally made card or item, unique for the page's life */
export function nextKey(): string {
  keySeq += 1;
  return `n${keySeq}`;
}

export function cardsOf(cols: Cols, column: Column): LocalCard[] {
  const s = cols[column];
  return s.status === "ready" ? s.cards : [];
}

export function isReady(cols: Cols, column: Column): boolean {
  return cols[column].status === "ready";
}

export function locate(cols: Cols, id: number): Located | null {
  for (const column of COLUMNS) {
    const index = cardsOf(cols, column).findIndex(c => c.id === id);
    if (index >= 0) return { column, index, card: cardsOf(cols, column)[index] };
  }
  return null;
}

function setCol(cols: Cols, column: Column, state: ColState): Cols {
  return { ...cols, [column]: state };
}

function setCards(cols: Cols, column: Column, cards: LocalCard[]): Cols {
  return setCol(cols, column, { status: "ready", cards });
}

function insertAt<T>(list: T[], index: number, item: T): T[] {
  const at = Math.max(0, Math.min(index, list.length));
  return [...list.slice(0, at), item, ...list.slice(at)];
}

function withoutCard(cols: Cols, id: number): Cols {
  let next = cols;
  for (const column of COLUMNS) {
    if (cardsOf(cols, column).some(c => c.id === id)) {
      next = setCards(next, column, cardsOf(cols, column).filter(c => c.id !== id));
    }
  }
  return next;
}

function updateCard(cols: Cols, id: number, fn: (c: LocalCard) => LocalCard): Cols {
  let next = cols;
  for (const column of COLUMNS) {
    if (cardsOf(cols, column).some(c => c.id === id)) {
      next = setCards(next, column, cardsOf(cols, column).map(c => (c.id === id ? fn(c) : c)));
    }
  }
  return next;
}

export function reduce(board: Board, action: Action): Board {
  const { cols } = board;
  switch (action.type) {
    case "loading":
      return { ...board, cols: setCol(cols, action.column, { status: "loading" }) };
    case "loaded":
      return {
        ...board,
        cols: setCol(cols, action.column, {
          status: "ready",
          cards: action.cards.map(c => ({ key: `s${c.id}`, id: c.id, title: c.title, done: c.done, total: c.total })),
        }),
      };
    case "failed":
      return { ...board, cols: setCol(cols, action.column, { status: "error", message: action.message }) };
    case "select":
      return { ...board, selected: action.id };
    case "move": {
      const at = locate(cols, action.id);
      if (!at || !isReady(cols, action.column)) return { ...board, moveError: null };
      let next = setCards(cols, at.column, cardsOf(cols, at.column).filter(c => c.id !== action.id));
      next = setCards(next, action.column, insertAt(cardsOf(next, action.column), action.index, at.card));
      return { ...board, cols: next, moveError: null };
    }
    case "moveBack": {
      const at = locate(cols, action.id);
      const message = `move error: ${action.message}`;
      if (!at || !isReady(cols, action.column)) return { ...board, moveError: message };
      let next = setCards(cols, at.column, cardsOf(cols, at.column).filter(c => c.id !== action.id));
      next = setCards(next, action.column, insertAt(cardsOf(next, action.column), action.index, at.card));
      return { ...board, cols: next, moveError: message };
    }
    case "addStart": {
      if (!isReady(cols, "todo")) return board;
      const card: LocalCard = { key: action.key, id: null, title: action.title, done: 0, total: 0 };
      return { ...board, cols: setCards(cols, "todo", [...cardsOf(cols, "todo"), card]), addError: null };
    }
    case "addAccepted": {
      if (!isReady(cols, "todo")) return board;
      const cards = cardsOf(cols, "todo").map(c => (c.key === action.key ? { ...c, id: action.id } : c));
      return { ...board, cols: setCards(cols, "todo", cards) };
    }
    case "addDeclined": {
      if (!isReady(cols, "todo")) return { ...board, addError: `add error: ${action.message}` };
      const cards = cardsOf(cols, "todo").filter(c => c.key !== action.key);
      return { ...board, cols: setCards(cols, "todo", cards), addError: `add error: ${action.message}` };
    }
    case "rename":
      return { ...board, cols: updateCard(cols, action.id, c => ({ ...c, title: action.title })) };
    case "counts":
      return {
        ...board,
        cols: updateCard(cols, action.id, c => ({
          ...c,
          done: c.done + (action.done ?? 0),
          total: c.total + (action.total ?? 0),
        })),
      };
    case "archive":
      return { ...board, cols: withoutCard(cols, action.id), selected: null, archiveError: null };
    case "archiveBack": {
      const message = `archive error: ${action.message}`;
      if (!isReady(cols, action.column)) return { ...board, archiveError: message };
      const cards = insertAt(cardsOf(cols, action.column), action.index, action.card);
      return { ...board, cols: setCards(cols, action.column, cards), archiveError: message };
    }
  }
}
