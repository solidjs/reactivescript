import type { Card, Column, Item } from "./api.js";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAME: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
/** the most cards Doing may hold (the server enforces it too) */
export const WIP_LIMIT = 3;

/** a card as the board shows it; `id` is null while its add is still in the air */
export type CardView = { key: string; id: number | null; title: string; done: number; total: number };
export type ColumnState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; cards: CardView[] };
export type Cols = Record<Column, ColumnState>;

export type ItemView = { key: string; id: number | null; text: string; done: boolean };
export type Checklist =
  | { cardId: number; status: "loading" }
  | { cardId: number; status: "error"; message: string }
  | { cardId: number; status: "ready"; items: ItemView[] };

export type Board = {
  cols: Cols;
  selected: number | null;
  checklist: Checklist | null;
  moveError: string | null;
  addError: string | null;
  archiveError: string | null;
  renameError: { cardId: number; message: string } | null;
  itemError: { cardId: number; message: string } | null;
};

export const initialBoard: Board = {
  cols: { todo: { status: "loading" }, doing: { status: "loading" }, done: { status: "loading" } },
  selected: null,
  checklist: null,
  moveError: null,
  addError: null,
  archiveError: null,
  renameError: null,
  itemError: null,
};

export type Dir = "left" | "right" | "up" | "down";
export type Plan = {
  column: Column;
  /** where the card shows after the move */
  index: number;
  /** the index sent to the server: the confirmed cards only, since pending adds are not on the server yet */
  serverIndex: number;
  disabled: boolean;
};

export type Action =
  | { type: "columnLoading"; column: Column }
  | { type: "columnLoaded"; column: Column; cards: Card[] }
  | { type: "columnFailed"; column: Column; message: string }
  | { type: "select"; id: number }
  | { type: "checklistLoaded"; cardId: number; items: Item[] }
  | { type: "checklistFailed"; cardId: number; message: string }
  | { type: "moveStart"; id: number; to: Column; index: number }
  | { type: "moveRollback"; id: number; column: Column; index: number; message: string }
  | { type: "renameStart"; id: number; title: string }
  | { type: "renameRollback"; id: number; title: string; message: string }
  | { type: "archiveStart"; id: number }
  | { type: "archiveRollback"; column: Column; index: number; card: CardView; message: string }
  | { type: "addStart"; key: string; title: string }
  | { type: "addAccepted"; key: string; id: number }
  | { type: "addRollback"; key: string; message: string }
  | { type: "toggleStart"; cardId: number; itemId: number; done: boolean }
  | { type: "toggleRollback"; cardId: number; itemId: number; done: boolean; message: string }
  | { type: "itemAddStart"; cardId: number; key: string; text: string }
  | { type: "itemAdded"; cardId: number; key: string; item: Item }
  | { type: "itemAddRollback"; cardId: number; key: string; message: string };

function cardView(c: Card): CardView {
  return { key: `c${c.id}`, id: c.id, title: c.title, done: c.done, total: c.total };
}

function itemView(i: Item): ItemView {
  return { key: `i${i.id}`, id: i.id, text: i.text, done: i.done };
}

/** edits the cards of every column that is loaded */
function editColumns(cols: Cols, edit: (cards: CardView[]) => CardView[]): Cols {
  const next = { ...cols };
  for (const column of COLUMNS) {
    const state = cols[column];
    if (state.status === "ready") next[column] = { status: "ready", cards: edit(state.cards) };
  }
  return next;
}

function mapCards(cols: Cols, f: (c: CardView) => CardView): Cols {
  return editColumns(cols, cards => cards.map(f));
}

function filterCards(cols: Cols, keep: (c: CardView) => boolean): Cols {
  return editColumns(cols, cards => cards.filter(keep));
}

export function locate(cols: Cols, id: number): { column: Column; index: number; card: CardView } | undefined {
  for (const column of COLUMNS) {
    const state = cols[column];
    if (state.status !== "ready") continue;
    const index = state.cards.findIndex(c => c.id === id);
    if (index >= 0) return { column, index, card: state.cards[index] };
  }
  return undefined;
}

/** inserts at `index`, clamped to the column's ends; an index past the end appends */
function insertCard(cols: Cols, column: Column, index: number, card: CardView): Cols {
  const state = cols[column];
  if (state.status !== "ready") return cols;
  const cards = [...state.cards];
  cards.splice(Math.min(Math.max(index, 0), cards.length), 0, card);
  const next = { ...cols };
  next[column] = { status: "ready", cards };
  return next;
}

/** takes the card off wherever it is and puts it at `index` of `column` */
function relocate(cols: Cols, id: number, column: Column, index: number): Cols {
  const found = locate(cols, id);
  if (!found) return cols;
  return insertCard(filterCards(cols, c => c.id !== id), column, index, found.card);
}

function adjustCard(cols: Cols, cardId: number, dDone: number, dTotal: number): Cols {
  return mapCards(cols, c => (c.id === cardId ? { ...c, done: c.done + dDone, total: c.total + dTotal } : c));
}

function updateItems(cl: Checklist | null, cardId: number, f: (items: ItemView[]) => ItemView[]): Checklist | null {
  if (!cl || cl.cardId !== cardId || cl.status !== "ready") return cl;
  return { ...cl, items: f(cl.items) };
}

function setItemDone(cl: Checklist | null, cardId: number, itemId: number, done: boolean): Checklist | null {
  return updateItems(cl, cardId, items => items.map(i => (i.id === itemId ? { ...i, done } : i)));
}

/** what a move button does, or null when it is not shown */
export function planMove(cols: Cols, column: Column, index: number, dir: Dir): Plan | null {
  const here = cols[column];
  if (here.status !== "ready") return null;
  if (dir === "up" || dir === "down") {
    const at = dir === "up" ? index - 1 : index + 1;
    const other = here.cards[at];
    if (!other || other.id === null) return null;
    return { column, index: at, serverIndex: at, disabled: false };
  }
  const i = COLUMNS.indexOf(column) + (dir === "left" ? -1 : 1);
  if (i < 0 || i >= COLUMNS.length) return null;
  const target = COLUMNS[i];
  const state = cols[target];
  if (state.status !== "ready") return { column: target, index: 0, serverIndex: 0, disabled: true };
  return {
    column: target,
    index: state.cards.length,
    serverIndex: state.cards.filter(c => c.id !== null).length,
    disabled: target === "doing" && state.cards.length >= WIP_LIMIT,
  };
}

export function boardReducer(s: Board, a: Action): Board {
  switch (a.type) {
    case "columnLoading":
      return { ...s, cols: { ...s.cols, [a.column]: { status: "loading" } } };
    case "columnLoaded":
      return { ...s, cols: { ...s.cols, [a.column]: { status: "ready", cards: a.cards.map(cardView) } } };
    case "columnFailed":
      return { ...s, cols: { ...s.cols, [a.column]: { status: "error", message: a.message } } };
    case "select":
      return { ...s, selected: a.id, checklist: { cardId: a.id, status: "loading" }, renameError: null, itemError: null };
    case "checklistLoaded":
      if (s.checklist?.cardId !== a.cardId) return s;
      return { ...s, checklist: { cardId: a.cardId, status: "ready", items: a.items.map(itemView) } };
    case "checklistFailed":
      if (s.checklist?.cardId !== a.cardId) return s;
      return { ...s, checklist: { cardId: a.cardId, status: "error", message: a.message } };
    case "moveStart":
      return { ...s, moveError: null, cols: relocate(s.cols, a.id, a.to, a.index) };
    case "moveRollback":
      return { ...s, moveError: a.message, cols: relocate(s.cols, a.id, a.column, a.index) };
    case "renameStart":
      return { ...s, renameError: null, cols: mapCards(s.cols, c => (c.id === a.id ? { ...c, title: a.title } : c)) };
    case "renameRollback":
      return {
        ...s,
        renameError: { cardId: a.id, message: a.message },
        cols: mapCards(s.cols, c => (c.id === a.id ? { ...c, title: a.title } : c)),
      };
    case "archiveStart":
      return { ...s, archiveError: null, selected: null, checklist: null, cols: filterCards(s.cols, c => c.id !== a.id) };
    case "archiveRollback":
      return { ...s, archiveError: a.message, cols: insertCard(s.cols, a.column, a.index, a.card) };
    case "addStart":
      // appended: Infinity clamps to the end of To do
      return {
        ...s,
        addError: null,
        cols: insertCard(s.cols, "todo", Infinity, { key: a.key, id: null, title: a.title, done: 0, total: 0 }),
      };
    case "addAccepted":
      return { ...s, cols: mapCards(s.cols, c => (c.key === a.key ? { ...c, id: a.id } : c)) };
    case "addRollback":
      return { ...s, addError: a.message, cols: filterCards(s.cols, c => c.key !== a.key) };
    case "toggleStart":
      return {
        ...s,
        itemError: null,
        checklist: setItemDone(s.checklist, a.cardId, a.itemId, a.done),
        cols: adjustCard(s.cols, a.cardId, a.done ? 1 : -1, 0),
      };
    case "toggleRollback":
      return {
        ...s,
        itemError: { cardId: a.cardId, message: a.message },
        checklist: setItemDone(s.checklist, a.cardId, a.itemId, !a.done),
        cols: adjustCard(s.cols, a.cardId, a.done ? -1 : 1, 0),
      };
    case "itemAddStart":
      return {
        ...s,
        itemError: null,
        checklist: updateItems(s.checklist, a.cardId, items => [...items, { key: a.key, id: null, text: a.text, done: false }]),
        cols: adjustCard(s.cols, a.cardId, 0, 1),
      };
    case "itemAdded":
      return {
        ...s,
        checklist: updateItems(s.checklist, a.cardId, items =>
          items.map(i => (i.key === a.key ? { key: a.key, id: a.item.id, text: a.item.text, done: a.item.done } : i)),
        ),
      };
    case "itemAddRollback":
      return {
        ...s,
        itemError: { cardId: a.cardId, message: a.message },
        checklist: updateItems(s.checklist, a.cardId, items => items.filter(i => i.key !== a.key)),
        cols: adjustCard(s.cols, a.cardId, 0, -1),
      };
  }
}
