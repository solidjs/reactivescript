import { fetchCards, type Card, type Column } from "./api";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;
export const DIRECTIONS = ["left", "right", "up", "down"] as const;
export type Direction = (typeof DIRECTIONS)[number];

/** A card as the board shows it. `id` is null while an add is still in the air. */
export type LocalCard = { key: string; id: number | null; title: string; done: number; total: number };

export type ColumnState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; cards: LocalCard[] };

export type Board = Record<Column, ColumnState>;

export const EMPTY_BOARD: Board = {
  todo: { status: "loading" },
  doing: { status: "loading" },
  done: { status: "loading" },
};

export function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

let keySeq = 0;
/** A local key for a card or item that exists only on this screen so far. */
export function tempKey(prefix: string): string {
  keySeq += 1;
  return `${prefix}-tmp-${keySeq}`;
}

function toLocal(c: Card): LocalCard {
  return { key: `card-${c.id}`, id: c.id, title: c.title, done: c.done, total: c.total };
}

export async function loadColumn(column: Column): Promise<ColumnState> {
  try {
    const cards = await fetchCards(column);
    return { status: "ready", cards: cards.map(toLocal) };
  } catch (e) {
    return { status: "error", message: messageOf(e) };
  }
}

export function readyCards(board: Board, column: Column): LocalCard[] | null {
  const s = board[column];
  return s.status === "ready" ? s.cards : null;
}

export function setColumn(board: Board, column: Column, state: ColumnState): Board {
  return { ...board, [column]: state };
}

function withCards(board: Board, column: Column, change: (cards: LocalCard[]) => LocalCard[]): Board {
  const s = board[column];
  if (s.status !== "ready") return board;
  const ready: ColumnState = { status: "ready", cards: change(s.cards) };
  return { ...board, [column]: ready };
}

export function findCard(
  board: Board,
  match: (c: LocalCard) => boolean,
): { column: Column; index: number; card: LocalCard } | null {
  for (const column of COLUMNS) {
    const s = board[column];
    if (s.status !== "ready") continue;
    const index = s.cards.findIndex(match);
    if (index >= 0) return { column, index, card: s.cards[index] };
  }
  return null;
}

export function takeCard(board: Board, key: string): Board {
  const found = findCard(board, (c) => c.key === key);
  if (!found) return board;
  return withCards(board, found.column, (cards) => cards.filter((c) => c.key !== key));
}

/** Puts a card at `index` of a column (clamped), replacing any copy of it already there. */
export function putCard(board: Board, column: Column, index: number, card: LocalCard): Board {
  return withCards(board, column, (cards) => {
    const rest = cards.filter((c) => c.key !== card.key);
    const at = Math.min(Math.max(index, 0), rest.length);
    return [...rest.slice(0, at), card, ...rest.slice(at)];
  });
}

export function appendCard(board: Board, column: Column, card: LocalCard): Board {
  return putCard(board, column, Number.MAX_SAFE_INTEGER, card);
}

/** Moves the card with `key` to `index` of `column`, keeping its current fields. */
export function relocate(board: Board, key: string, column: Column, index: number): Board {
  const now = findCard(board, (c) => c.key === key);
  if (!now) return board;
  return putCard(takeCard(board, key), column, index, now.card);
}

export function updateCard(
  board: Board,
  match: (c: LocalCard) => boolean,
  change: (c: LocalCard) => LocalCard,
): Board {
  const next: Board = { ...board };
  for (const column of COLUMNS) {
    const s = board[column];
    if (s.status === "ready" && s.cards.some(match)) {
      const ready: ColumnState = { status: "ready", cards: s.cards.map((c) => (match(c) ? change(c) : c)) };
      next[column] = ready;
    }
  }
  return next;
}

function neighbourColumn(column: Column, step: number): Column | null {
  const i = COLUMNS.indexOf(column) + step;
  return i < 0 || i >= COLUMNS.length ? null : COLUMNS[i];
}

/**
 * Where a card at `from` goes on `dir`. Null when the button has nowhere to go (hidden).
 * `open` is false when the target column is not loaded or Doing is full (disabled).
 */
export function destination(
  board: Board,
  from: { column: Column; index: number },
  dir: Direction,
): { column: Column; index: number; open: boolean } | null {
  if (dir === "up" || dir === "down") {
    const count = readyCards(board, from.column)?.length ?? 0;
    const index = dir === "up" ? from.index - 1 : from.index + 1;
    if (index < 0 || index >= count) return null;
    return { column: from.column, index, open: true };
  }
  const column = neighbourColumn(from.column, dir === "left" ? -1 : 1);
  if (!column) return null;
  const cards = readyCards(board, column);
  if (!cards) return { column, index: 0, open: false };
  const open = !(column === "doing" && cards.length >= WIP_LIMIT);
  return { column, index: cards.length, open };
}
