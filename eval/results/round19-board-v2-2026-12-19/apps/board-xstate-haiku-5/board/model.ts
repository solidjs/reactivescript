// Pure model of the sprint board. The server's data is the "base"; everything the user has
// asked for and the server has not yet declined or accepted is an operation on top of it.
// The screen is always the base with the operations replayed in order, so a declined
// operation simply drops out and the rest stay on screen.
import type { Column } from "../api";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

export type Direction = "left" | "right" | "up" | "down";

export type BoardCard = { key: string; id: number | null; title: string; done: number; total: number };
export type Board = Record<Column, BoardCard[]>;
export type ShownItem = { key: string; id: number | null; text: string; done: boolean };

export type OpBody =
  | { kind: "move"; id: number; column: Column; index: number }
  | { kind: "rename"; id: number; title: string }
  | { kind: "add"; column: Column; title: string }
  | { kind: "archive"; id: number }
  | { kind: "toggle"; cardId: number; itemId: number; to: boolean }
  | { kind: "addItem"; cardId: number; text: string };

/** A user action sent to the server. `serverId` is the id the server answered with, once accepted. */
export type Op = OpBody & { req: number; status: "pending" | "accepted"; serverId?: number };

export type Target = { column: Column; index: number; from: Column };

const onEach = (board: Board, f: (cards: BoardCard[]) => BoardCard[]): Board => ({
  todo: f(board.todo),
  doing: f(board.doing),
  done: f(board.done),
});

export function applyToBoard(board: Board, op: Op): Board {
  switch (op.kind) {
    case "move": {
      const { id, column, index } = op;
      const from = COLUMNS.find(c => board[c].some(card => card.id === id));
      if (from === undefined) return board;
      const card = board[from].find(c => c.id === id);
      if (card === undefined) return board;
      const rest: Board = { ...board, [from]: board[from].filter(c => c !== card) };
      const target = [...rest[column]];
      target.splice(Math.min(Math.max(index, 0), target.length), 0, card);
      return { ...rest, [column]: target };
    }
    case "rename": {
      const { id, title } = op;
      return onEach(board, cards => cards.map(c => (c.id === id ? { ...c, title } : c)));
    }
    case "archive": {
      const { id } = op;
      return onEach(board, cards => cards.filter(c => c.id !== id));
    }
    case "add": {
      const { column, title } = op;
      const id = op.serverId ?? null;
      if (id !== null && COLUMNS.some(c => board[c].some(card => card.id === id))) return board;
      const card: BoardCard = { key: `add${op.req}`, id, title, done: 0, total: 0 };
      return { ...board, [column]: [...board[column], card] };
    }
    case "toggle":
    case "addItem":
      // a card's counts come from its checklist, see withCounts
      return board;
  }
}

export function applyToItems(items: ShownItem[], cardId: number, op: Op): ShownItem[] {
  if (op.kind === "toggle" && op.cardId === cardId) {
    const { itemId, to } = op;
    return items.map(item => (item.id === itemId ? { ...item, done: to } : item));
  }
  if (op.kind === "addItem" && op.cardId === cardId) {
    const { text, req, serverId } = op;
    if (serverId !== undefined && items.some(item => item.id === serverId)) return items;
    return [...items, { key: `item${req}`, id: serverId ?? null, text, done: false }];
  }
  return items;
}

/** what the screen shows: the base with every operation replayed */
export function shownBoard(base: Board, ops: Op[]): Board {
  return ops.reduce(applyToBoard, base);
}

/** a card whose checklist is known shows the counts of its shown items */
export function withCounts(board: Board, itemsOf: (cardId: number) => ShownItem[] | undefined): Board {
  return onEach(board, cards =>
    cards.map(c => {
      const items = c.id === null ? undefined : itemsOf(c.id);
      return items === undefined ? c : { ...c, done: items.filter(i => i.done).length, total: items.length };
    }),
  );
}

/** the checklist as shown for card `cardId` */
export function shownItems(base: ShownItem[], cardId: number, ops: Op[]): ShownItem[] {
  return ops.reduce((items, op) => applyToItems(items, cardId, op), base);
}

export function findCard(board: Board, id: number): { card: BoardCard; column: Column } | undefined {
  for (const column of COLUMNS) {
    const card = board[column].find(c => c.id === id);
    if (card !== undefined) return { card, column };
  }
  return undefined;
}

/** where a move button would put card `id`, ignoring the work-in-progress limit; null when there is nowhere to go */
export function neighbor(
  board: Board,
  loaded: (c: Column) => boolean,
  id: number,
  direction: Direction,
): Target | null {
  const from = COLUMNS.find(c => board[c].some(card => card.id === id));
  if (from === undefined) return null;
  const at = board[from].findIndex(card => card.id === id);
  const pos = COLUMNS.indexOf(from);
  if (direction === "left" || direction === "right") {
    const column = COLUMNS[pos + (direction === "left" ? -1 : 1)];
    if (column === undefined || !loaded(column)) return null;
    return { column, index: board[column].length, from };
  }
  if (direction === "up") return at > 0 ? { column: from, index: at - 1, from } : null;
  return at < board[from].length - 1 ? { column: from, index: at + 1, from } : null;
}

/** entering Doing from another column is refused while Doing is full */
export function enterBlocked(board: Board, target: Target): boolean {
  return target.column === "doing" && target.from !== "doing" && board.doing.length >= WIP_LIMIT;
}

export function planMove(
  board: Board,
  loaded: (c: Column) => boolean,
  id: number,
  direction: Direction,
): Target | null {
  const target = neighbor(board, loaded, id, direction);
  return target !== null && !enterBlocked(board, target) ? target : null;
}
