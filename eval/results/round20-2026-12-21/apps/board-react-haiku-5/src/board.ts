import type { Card as ApiCard, Column, Item } from "./api";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

/** A card as the board shows it. `id` is null while its add is still in the air. */
export type BoardCard = { uid: string; id: number | null; title: string; done: number; total: number };
export type ColumnState = { status: "loading" | "error" | "ok"; error: string; cards: BoardCard[] };
export type ItemRow = { uid: string; id: number | null; text: string; done: boolean };
/** The checklist of the selected card. */
export type Checklist = { id: number; status: "loading" | "error" | "ok"; error: string; items: ItemRow[] };
export type Origin = { column: Column; index: number };
export type MoveButton = { dir: "left" | "right" | "up" | "down"; to: Column; index: number; disabled: boolean };

export type Board = {
  cols: Record<Column, ColumnState>;
  selected: number | null;
  checklist: Checklist | null;
  moveError: string | null;
  addError: string | null;
  archiveError: string | null;
  renameError: string | null;
  itemError: string | null;
};

const emptyColumn: ColumnState = { status: "loading", error: "", cards: [] };

export const initialBoard: Board = {
  cols: { todo: emptyColumn, doing: emptyColumn, done: emptyColumn },
  selected: null,
  checklist: null,
  moveError: null,
  addError: null,
  archiveError: null,
  renameError: null,
  itemError: null,
};

let uidSeq = 0;
/** A key for an optimistic row that has no server id yet. */
export function newUid(): string {
  uidSeq += 1;
  return `n${uidSeq}`;
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export type BoardAction =
  | { type: "column-loading"; column: Column }
  | { type: "column-loaded"; column: Column; cards: ApiCard[] }
  | { type: "column-failed"; column: Column; message: string }
  | { type: "select"; id: number }
  | { type: "move"; id: number; to: Column; index: number }
  | { type: "move-declined"; id: number; to: Column; origin: Origin; message: string }
  | { type: "add"; uid: string; title: string }
  | { type: "add-accepted"; uid: string; id: number }
  | { type: "add-declined"; uid: string; message: string }
  | { type: "rename"; id: number; title: string }
  | { type: "rename-declined"; id: number; attempted: string; previous: string; message: string }
  | { type: "archive"; id: number }
  | { type: "archive-declined"; id: number; card: BoardCard; origin: Origin; message: string }
  | { type: "checklist-loaded"; id: number; items: Item[] }
  | { type: "checklist-failed"; id: number; message: string }
  | { type: "item-toggle"; cardId: number; itemId: number; done: boolean }
  | { type: "item-toggle-declined"; cardId: number; itemId: number; attempted: boolean; message: string }
  | { type: "item-add"; cardId: number; uid: string; text: string }
  | { type: "item-add-accepted"; cardId: number; uid: string; item: Item }
  | { type: "item-add-declined"; cardId: number; uid: string; message: string };

export function locate(board: Board, id: number): { column: Column; index: number; card: BoardCard } | null {
  for (const column of COLUMNS) {
    const cards = board.cols[column].cards;
    const index = cards.findIndex(c => c.id === id);
    if (index !== -1) return { column, index, card: cards[index] };
  }
  return null;
}

/** The counts a card shows: the checklist's own when it is loaded, else the counts the column gave. */
export function displayed(board: Board, card: BoardCard): BoardCard {
  const cl = board.checklist;
  if (card.id === null || !cl || cl.id !== card.id || cl.status !== "ok") return card;
  return { ...card, done: cl.items.filter(i => i.done).length, total: cl.items.length };
}

function canEnter(board: Board, column: Column): boolean {
  if (board.cols[column].status !== "ok") return false;
  return column !== "doing" || board.cols.doing.cards.length < WIP_LIMIT;
}

/** The move buttons a card shows; a button with nowhere to go is left out. */
export function moveButtons(board: Board, id: number): MoveButton[] {
  const found = locate(board, id);
  if (!found) return [];
  const { column, index } = found;
  const cards = board.cols[column].cards;
  const at = COLUMNS.indexOf(column);
  const buttons: MoveButton[] = [];
  // a neighbour whose add is still in the air cannot be swapped with yet, so there is nowhere to go
  if (index > 0 && cards[index - 1].id !== null) {
    buttons.push({ dir: "up", to: column, index: index - 1, disabled: false });
  }
  if (index < cards.length - 1 && cards[index + 1].id !== null) {
    buttons.push({ dir: "down", to: column, index: index + 1, disabled: false });
  }
  if (at > 0) {
    const to = COLUMNS[at - 1];
    buttons.push({ dir: "left", to, index: board.cols[to].cards.length, disabled: !canEnter(board, to) });
  }
  if (at < COLUMNS.length - 1) {
    const to = COLUMNS[at + 1];
    buttons.push({ dir: "right", to, index: board.cols[to].cards.length, disabled: !canEnter(board, to) });
  }
  return buttons;
}

function setColumn(board: Board, column: Column, state: ColumnState): Board {
  return { ...board, cols: { ...board.cols, [column]: state } };
}

function setCards(board: Board, column: Column, cards: BoardCard[]): Board {
  return setColumn(board, column, { ...board.cols[column], cards });
}

function removeCard(board: Board, column: Column, id: number): Board {
  return setCards(board, column, board.cols[column].cards.filter(c => c.id !== id));
}

function placeAt(board: Board, column: Column, card: BoardCard, index: number): Board {
  const cards = board.cols[column].cards;
  const at = Math.max(0, Math.min(index, cards.length));
  return setCards(board, column, [...cards.slice(0, at), card, ...cards.slice(at)]);
}

function mapCard(board: Board, id: number, change: (c: BoardCard) => BoardCard): Board {
  let next = board;
  for (const column of COLUMNS) {
    if (board.cols[column].cards.some(c => c.id === id)) {
      next = setCards(next, column, next.cols[column].cards.map(c => (c.id === id ? change(c) : c)));
    }
  }
  return next;
}

function withChecklist(board: Board, cardId: number, change: (cl: Checklist) => Checklist): Board {
  const cl = board.checklist;
  if (!cl || cl.id !== cardId) return board;
  return { ...board, checklist: change(cl) };
}

function isSelected(board: Board, cardId: number): boolean {
  return board.checklist !== null && board.checklist.id === cardId;
}

export function boardReducer(board: Board, action: BoardAction): Board {
  switch (action.type) {
    case "column-loading":
      return setColumn(board, action.column, { ...board.cols[action.column], status: "loading" });

    case "column-loaded": {
      // optimistic adds still in the air stay at the bottom of their column
      const pending = board.cols[action.column].cards.filter(c => c.id === null);
      const fresh: BoardCard[] = action.cards.map(c => ({
        uid: `s${c.id}`,
        id: c.id,
        title: c.title,
        done: c.done,
        total: c.total,
      }));
      return setColumn(board, action.column, { status: "ok", error: "", cards: [...fresh, ...pending] });
    }

    case "column-failed":
      return setColumn(board, action.column, { ...board.cols[action.column], status: "error", error: action.message });

    case "select": {
      if (action.id === board.selected) return board;
      return {
        ...board,
        selected: action.id,
        checklist: { id: action.id, status: "loading", error: "", items: [] },
        renameError: null,
        itemError: null,
      };
    }

    case "move": {
      const found = locate(board, action.id);
      if (!found) return { ...board, moveError: null };
      const moved = placeAt(removeCard(board, found.column, action.id), action.to, found.card, action.index);
      return { ...moved, moveError: null };
    }

    case "move-declined": {
      const found = locate(board, action.id);
      const restored =
        found && found.column === action.to
          ? placeAt(removeCard(board, found.column, action.id), action.origin.column, found.card, action.origin.index)
          : board;
      return { ...restored, moveError: action.message };
    }

    case "add":
      return {
        ...setCards(board, "todo", [
          ...board.cols.todo.cards,
          { uid: action.uid, id: null, title: action.title, done: 0, total: 0 },
        ]),
        addError: null,
      };

    case "add-accepted":
      return setCards(
        board,
        "todo",
        board.cols.todo.cards.map(c => (c.uid === action.uid ? { ...c, id: action.id } : c)),
      );

    case "add-declined":
      return {
        ...setCards(board, "todo", board.cols.todo.cards.filter(c => c.uid !== action.uid)),
        addError: action.message,
      };

    case "rename":
      return { ...mapCard(board, action.id, c => ({ ...c, title: action.title })), renameError: null };

    case "rename-declined": {
      const next = mapCard(board, action.id, c =>
        c.title === action.attempted ? { ...c, title: action.previous } : c,
      );
      return { ...next, renameError: board.selected === action.id ? action.message : board.renameError };
    }

    case "archive": {
      const found = locate(board, action.id);
      const next = found ? removeCard(board, found.column, action.id) : board;
      if (board.selected !== action.id) return { ...next, archiveError: null };
      return {
        ...next,
        selected: null,
        checklist: null,
        renameError: null,
        itemError: null,
        archiveError: null,
      };
    }

    case "archive-declined": {
      const next = locate(board, action.id) ? board : placeAt(board, action.origin.column, action.card, action.origin.index);
      return { ...next, archiveError: action.message };
    }

    case "checklist-loaded":
      return withChecklist(board, action.id, cl => ({
        ...cl,
        status: "ok",
        error: "",
        items: action.items.map(i => ({ uid: `i${i.id}`, id: i.id, text: i.text, done: i.done })),
      }));

    case "checklist-failed":
      return withChecklist(board, action.id, cl => ({ ...cl, status: "error", error: action.message }));

    case "item-toggle":
      return {
        ...withChecklist(board, action.cardId, cl => ({
          ...cl,
          items: cl.items.map(row => (row.id === action.itemId ? { ...row, done: action.done } : row)),
        })),
        itemError: null,
      };

    case "item-toggle-declined": {
      const next = withChecklist(board, action.cardId, cl => ({
        ...cl,
        items: cl.items.map(row =>
          row.id === action.itemId && row.done === action.attempted ? { ...row, done: !action.attempted } : row,
        ),
      }));
      return { ...next, itemError: isSelected(board, action.cardId) ? action.message : board.itemError };
    }

    case "item-add":
      return {
        ...withChecklist(board, action.cardId, cl => ({
          ...cl,
          items: [...cl.items, { uid: action.uid, id: null, text: action.text, done: false }],
        })),
        itemError: null,
      };

    case "item-add-accepted":
      return withChecklist(board, action.cardId, cl => ({
        ...cl,
        items: cl.items.map(row =>
          row.uid === action.uid
            ? { uid: row.uid, id: action.item.id, text: action.item.text, done: action.item.done }
            : row,
        ),
      }));

    case "item-add-declined": {
      const next = withChecklist(board, action.cardId, cl => ({
        ...cl,
        items: cl.items.filter(row => row.uid !== action.uid),
      }));
      return { ...next, itemError: isSelected(board, action.cardId) ? action.message : board.itemError };
    }
  }
}
