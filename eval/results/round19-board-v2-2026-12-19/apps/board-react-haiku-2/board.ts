import type { Card as ServerCard, Column, Item as ServerItem } from "./api.js";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAME: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

export type Status = "loading" | "ok" | "error";
export type CardView = { key: string; id: number | null; title: string; done: number; total: number };
export type ItemView = { key: string; id: number | null; text: string; done: boolean };
export type ColumnState = { status: Status; error: string; cards: CardView[] };
export type Cols = Record<Column, ColumnState>;
export type Checklist = { cardId: number; status: Status; error: string; items: ItemView[] };
export type Board = {
  cols: Cols;
  selectedId: number | null;
  checklist: Checklist | null;
  moveError: string;
  addError: string;
  archiveError: string;
  renameError: string;
  itemError: string;
};
export type MoveDir = "left" | "right" | "up" | "down";
export type Move = { dir: MoveDir; from: Column; fromIndex: number; to: Column; index: number; disabled: boolean };

export type Action =
  | { type: "colLoading"; col: Column }
  | { type: "colOk"; col: Column; cards: ServerCard[] }
  | { type: "colFail"; col: Column; message: string }
  | { type: "select"; id: number }
  | { type: "moveStart"; id: number; to: Column; index: number }
  | { type: "moveFail"; id: number; col: Column; index: number; message: string }
  | { type: "addStart"; key: string; title: string }
  | { type: "addOk"; key: string; id: number }
  | { type: "addFail"; key: string; message: string }
  | { type: "renameStart"; id: number; title: string }
  | { type: "renameFail"; id: number; prevTitle: string; message: string }
  | { type: "archiveStart"; id: number }
  | { type: "archiveFail"; card: CardView; col: Column; index: number; message: string }
  | { type: "checklistOk"; cardId: number; items: ServerItem[] }
  | { type: "checklistFail"; cardId: number; message: string }
  | { type: "toggleStart"; cardId: number; itemId: number; done: boolean; delta: number }
  | { type: "toggleFail"; cardId: number; itemId: number; done: boolean; delta: number; message: string }
  | { type: "itemAddStart"; cardId: number; key: string; text: string }
  | { type: "itemAddOk"; cardId: number; key: string; item: ServerItem }
  | { type: "itemAddFail"; cardId: number; key: string; message: string };

let seq = 0;
/** a key for a local, not yet saved, card or item (called from event handlers only) */
export function newKey(): string {
  seq += 1;
  return `n${seq}`;
}

export function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

const emptyColumn = (): ColumnState => ({ status: "loading", error: "", cards: [] });

export const INITIAL_BOARD: Board = {
  cols: { todo: emptyColumn(), doing: emptyColumn(), done: emptyColumn() },
  selectedId: null,
  checklist: null,
  moveError: "",
  addError: "",
  archiveError: "",
  renameError: "",
  itemError: "",
};

const serverCard = (c: ServerCard): CardView => ({ key: `c${c.id}`, id: c.id, title: c.title, done: c.done, total: c.total });
const serverItem = (i: ServerItem): ItemView => ({ key: `i${i.id}`, id: i.id, text: i.text, done: i.done });

const pendingOf = (cards: CardView[]): CardView[] => cards.filter(c => c.id === null);

function setColumn(s: Board, col: Column, next: ColumnState): Board {
  return { ...s, cols: { ...s.cols, [col]: next } };
}

function editCards(cols: Cols, match: (c: CardView) => boolean, change: (c: CardView) => CardView): Cols {
  const out = { ...cols };
  for (const col of COLUMNS) out[col] = { ...cols[col], cards: cols[col].cards.map(c => (match(c) ? change(c) : c)) };
  return out;
}

function dropCards(cols: Cols, match: (c: CardView) => boolean): Cols {
  const out = { ...cols };
  for (const col of COLUMNS) out[col] = { ...cols[col], cards: cols[col].cards.filter(c => !match(c)) };
  return out;
}

/** where a saved card is on the board as shown */
export function locate(cols: Cols, id: number): { card: CardView; col: Column; index: number } | undefined {
  for (const col of COLUMNS) {
    const index = cols[col].cards.findIndex(c => c.id === id);
    if (index >= 0) return { card: cols[col].cards[index], col, index };
  }
  return undefined;
}

function insertAt(cols: Cols, col: Column, index: number, card: CardView): Cols {
  const list = [...cols[col].cards];
  list.splice(Math.min(Math.max(index, 0), list.length), 0, card);
  return { ...cols, [col]: { ...cols[col], cards: list } };
}

function moveCardTo(cols: Cols, id: number, to: Column, index: number): Cols {
  const found = locate(cols, id);
  if (!found) return cols;
  return insertAt(dropCards(cols, c => c.id === id), to, index, found.card);
}

function editItems(cl: Checklist | null, cardId: number, match: (i: ItemView) => boolean, change: (i: ItemView) => ItemView): Checklist | null {
  if (!cl || cl.cardId !== cardId) return cl;
  return { ...cl, items: cl.items.map(i => (match(i) ? change(i) : i)) };
}

function appendItem(cl: Checklist | null, cardId: number, item: ItemView): Checklist | null {
  if (!cl || cl.cardId !== cardId) return cl;
  return { ...cl, items: [...cl.items, item] };
}

function dropItem(cl: Checklist | null, cardId: number, key: string): Checklist | null {
  if (!cl || cl.cardId !== cardId) return cl;
  return { ...cl, items: cl.items.filter(i => i.key !== key) };
}

const ownsChecklist = (s: Board, cardId: number): boolean => s.checklist !== null && s.checklist.cardId === cardId;

export function boardReducer(s: Board, a: Action): Board {
  switch (a.type) {
    case "colLoading":
      return setColumn(s, a.col, { status: "loading", error: "", cards: pendingOf(s.cols[a.col].cards) });
    case "colOk":
      return setColumn(s, a.col, { status: "ok", error: "", cards: [...a.cards.map(serverCard), ...pendingOf(s.cols[a.col].cards)] });
    case "colFail":
      return setColumn(s, a.col, { status: "error", error: a.message, cards: pendingOf(s.cols[a.col].cards) });
    case "select":
      if (a.id === s.selectedId) return s;
      return { ...s, selectedId: a.id, checklist: { cardId: a.id, status: "loading", error: "", items: [] }, renameError: "", itemError: "" };
    case "moveStart":
      return { ...s, cols: moveCardTo(s.cols, a.id, a.to, a.index), moveError: "" };
    case "moveFail":
      return { ...s, cols: moveCardTo(s.cols, a.id, a.col, a.index), moveError: `move error: ${a.message}` };
    case "addStart": {
      const todo = s.cols.todo;
      const card: CardView = { key: a.key, id: null, title: a.title, done: 0, total: 0 };
      return { ...setColumn(s, "todo", { ...todo, cards: [...todo.cards, card] }), addError: "" };
    }
    case "addOk":
      return { ...s, cols: editCards(s.cols, c => c.key === a.key, c => ({ ...c, id: a.id })) };
    case "addFail":
      return { ...s, cols: dropCards(s.cols, c => c.key === a.key), addError: `add error: ${a.message}` };
    case "renameStart":
      return { ...s, cols: editCards(s.cols, c => c.id === a.id, c => ({ ...c, title: a.title })), renameError: "" };
    case "renameFail":
      return {
        ...s,
        cols: editCards(s.cols, c => c.id === a.id, c => ({ ...c, title: a.prevTitle })),
        renameError: s.selectedId === a.id ? `rename error: ${a.message}` : s.renameError,
      };
    case "archiveStart":
      return { ...s, cols: dropCards(s.cols, c => c.id === a.id), selectedId: null, checklist: null, renameError: "", itemError: "", archiveError: "" };
    case "archiveFail":
      return { ...s, cols: insertAt(s.cols, a.col, a.index, a.card), archiveError: `archive error: ${a.message}` };
    case "checklistOk": {
      const cl = s.checklist;
      if (!cl || cl.cardId !== a.cardId) return s;
      return { ...s, checklist: { cardId: a.cardId, status: "ok", error: "", items: a.items.map(serverItem) } };
    }
    case "checklistFail": {
      const cl = s.checklist;
      if (!cl || cl.cardId !== a.cardId) return s;
      return { ...s, checklist: { ...cl, status: "error", error: a.message } };
    }
    case "toggleStart":
      return {
        ...s,
        cols: editCards(s.cols, c => c.id === a.cardId, c => ({ ...c, done: c.done + a.delta })),
        checklist: editItems(s.checklist, a.cardId, i => i.id === a.itemId, i => ({ ...i, done: a.done })),
        itemError: "",
      };
    case "toggleFail":
      return {
        ...s,
        cols: editCards(s.cols, c => c.id === a.cardId, c => ({ ...c, done: c.done + a.delta })),
        checklist: editItems(s.checklist, a.cardId, i => i.id === a.itemId, i => ({ ...i, done: a.done })),
        itemError: ownsChecklist(s, a.cardId) ? `item error: ${a.message}` : s.itemError,
      };
    case "itemAddStart":
      return {
        ...s,
        cols: editCards(s.cols, c => c.id === a.cardId, c => ({ ...c, total: c.total + 1 })),
        checklist: appendItem(s.checklist, a.cardId, { key: a.key, id: null, text: a.text, done: false }),
        itemError: "",
      };
    case "itemAddOk":
      return {
        ...s,
        checklist: editItems(s.checklist, a.cardId, i => i.key === a.key, i => ({ key: i.key, id: a.item.id, text: a.item.text, done: a.item.done })),
      };
    case "itemAddFail":
      return {
        ...s,
        cols: editCards(s.cols, c => c.id === a.cardId, c => ({ ...c, total: c.total - 1 })),
        checklist: dropItem(s.checklist, a.cardId, a.key),
        itemError: ownsChecklist(s, a.cardId) ? `item error: ${a.message}` : s.itemError,
      };
  }
}

/** the move buttons a card shows, as its position on the board allows them */
export function movesFor(board: Board, col: Column, index: number): Move[] {
  const cards = board.cols[col].cards;
  const ci = COLUMNS.indexOf(col);
  const doingFull = board.cols.doing.cards.length >= WIP_LIMIT;
  const blocked = (to: Column): boolean =>
    board.cols[to].status !== "ok" || board.cols[to].cards.some(c => c.id === null) || (to === "doing" && doingFull);
  const moves: Move[] = [];
  if (ci > 0) {
    const to = COLUMNS[ci - 1];
    moves.push({ dir: "left", from: col, fromIndex: index, to, index: board.cols[to].cards.length, disabled: blocked(to) });
  }
  if (ci < COLUMNS.length - 1) {
    const to = COLUMNS[ci + 1];
    moves.push({ dir: "right", from: col, fromIndex: index, to, index: board.cols[to].cards.length, disabled: blocked(to) });
  }
  if (index > 0 && cards[index - 1].id !== null) {
    moves.push({ dir: "up", from: col, fromIndex: index, to: col, index: index - 1, disabled: false });
  }
  if (index < cards.length - 1 && cards[index + 1].id !== null) {
    moves.push({ dir: "down", from: col, fromIndex: index, to: col, index: index + 1, disabled: false });
  }
  return moves;
}
