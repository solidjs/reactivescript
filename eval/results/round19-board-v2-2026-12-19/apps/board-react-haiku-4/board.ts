// Pure board state helpers shared by the board and archive pages.

export type Column = "todo" | "doing" | "done";
export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
/** Doing holds at most this many cards. The server enforces it too. */
export const WIP_LIMIT = 3;

export type Dir = "left" | "right" | "up" | "down";
export type Status = { kind: "loading" } | { kind: "ok" } | { kind: "error"; message: string };

/** A card as the page shows it. `id` is null while the server has not yet answered its add. */
export type Card = { key: string; id: number | null; title: string; done: number; total: number };
export type ColumnState = { status: Status; cards: Card[] };
export type Board = Record<Column, ColumnState>;

export type Item = { key: string; id: number | null; text: string; done: boolean };
export type Checklist = { cardId: number; status: Status; items: Item[] };
/** A failure shown in the detail of one card. */
export type CardFailure = { cardId: number; message: string };

let keySeq = 0;
/** A key for a row that exists only on this page until the server answers. */
export function localKey(): string {
  keySeq += 1;
  return `local-${keySeq}`;
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function emptyBoard(): Board {
  return {
    todo: { status: { kind: "loading" }, cards: [] },
    doing: { status: { kind: "loading" }, cards: [] },
    done: { status: { kind: "loading" }, cards: [] },
  };
}

export function locate(board: Board, id: number): { column: Column; index: number } | null {
  for (const column of COLUMNS) {
    const index = board[column].cards.findIndex(c => c.id === id);
    if (index >= 0) return { column, index };
  }
  return null;
}

export function updateColumn(board: Board, column: Column, f: (cs: ColumnState) => ColumnState): Board {
  const next = { ...board };
  next[column] = f(board[column]);
  return next;
}

/** Changes every card that matches. */
export function mapCards(board: Board, match: (c: Card) => boolean, f: (c: Card) => Card): Board {
  const next = { ...board };
  for (const column of COLUMNS) {
    const cs = board[column];
    if (cs.cards.some(match)) next[column] = { ...cs, cards: cs.cards.map(c => (match(c) ? f(c) : c)) };
  }
  return next;
}

/** Takes every matching card off the board. */
export function detach(board: Board, match: (c: Card) => boolean): Board {
  const next = { ...board };
  for (const column of COLUMNS) {
    const cs = board[column];
    if (cs.cards.some(match)) next[column] = { ...cs, cards: cs.cards.filter(c => !match(c)) };
  }
  return next;
}

/** Puts a card into `column` at `index` (clamped to the end). */
export function attach(board: Board, column: Column, index: number, card: Card): Board {
  return updateColumn(board, column, cs => {
    const cards = [...cs.cards];
    cards.splice(Math.min(index, cards.length), 0, card);
    return { ...cs, cards };
  });
}

/** Moves the card with `id` to `column` at `index`, as the list stands once the card is off it. */
export function relocate(board: Board, id: number, column: Column, index: number): Board {
  const from = locate(board, id);
  if (!from) return board;
  const card = board[from.column].cards[from.index];
  return attach(detach(board, c => c.id === id), column, index, card);
}

/** A card can be moved into a column only when that column is showing its cards and, for Doing, has room. */
export function canEnter(board: Board, column: Column): boolean {
  if (board[column].status.kind !== "ok") return false;
  return column !== "doing" || board.doing.cards.length < WIP_LIMIT;
}
