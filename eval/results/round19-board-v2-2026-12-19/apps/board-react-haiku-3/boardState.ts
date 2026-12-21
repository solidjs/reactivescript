import type { Card, Column, Item } from "./api.js";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

let keySeq = 0;
/** a key for a row that exists only on this screen until the server answers */
export function newKey(): string {
  keySeq += 1;
  return `local-${keySeq}`;
}

let loadSeq = 0;
/** identifies one checklist load, so a late answer for an earlier selection is ignored */
export function newLoadId(): number {
  loadSeq += 1;
  return loadSeq;
}

export type Load = { status: "loading" } | { status: "ok" } | { status: "error"; message: string };

/** a card as the board shows it; id is null while the server has not answered an add */
export type CardView = { key: string; id: number | null; title: string; done: number; total: number };
export type ColumnState = { load: Load; cards: CardView[] };
export type Cols = Record<Column, ColumnState>;

export type ItemView = { key: string; id: number | null; text: string; done: boolean };
export type Checklist = {
  loadId: number;
  cardId: number;
  status: "loading" | "ok" | "error";
  error: string;
  items: ItemView[];
};

export type Place = { col: Column; index: number };
export type Spot = Place & { card: CardView };
export type Dir = "left" | "right" | "up" | "down";
export type Move = { id: number; from: Place; to: Place };

export type BoardState = {
  cols: Cols;
  selected: number | null;
  checklist: Checklist | null;
  moveError: string | null;
  addError: string | null;
  renameError: string | null;
  archiveError: string | null;
  itemError: string | null;
};

export const initialBoard: BoardState = {
  cols: {
    todo: { load: { status: "loading" }, cards: [] },
    doing: { load: { status: "loading" }, cards: [] },
    done: { load: { status: "loading" }, cards: [] },
  },
  selected: null,
  checklist: null,
  moveError: null,
  addError: null,
  renameError: null,
  archiveError: null,
  itemError: null,
};

export type Action =
  | { type: "columnLoading"; col: Column }
  | { type: "columnLoaded"; col: Column; cards: Card[] }
  | { type: "columnFailed"; col: Column; message: string }
  | { type: "select"; id: number; loadId: number }
  | { type: "checklistLoaded"; loadId: number; items: Item[] }
  | { type: "checklistFailed"; loadId: number; message: string }
  | { type: "move"; move: Move }
  | { type: "moveFailed"; move: Move; message: string }
  | { type: "renameStart"; id: number; title: string }
  | { type: "renameFailed"; id: number; previous: string; message: string }
  | { type: "archiveStart"; id: number }
  | { type: "archiveFailed"; spot: Spot; message: string }
  | { type: "addStart"; key: string; title: string }
  | { type: "addLanded"; key: string; id: number }
  | { type: "addFailed"; key: string; message: string }
  | { type: "toggleStart"; cardId: number; itemId: number; done: boolean }
  | { type: "toggleFailed"; cardId: number; itemId: number; done: boolean; message: string }
  | { type: "addItemStart"; cardId: number; key: string; text: string }
  | { type: "addItemLanded"; cardId: number; key: string; item: Item }
  | { type: "addItemFailed"; cardId: number; key: string; message: string };

const cardView = (c: Card): CardView => ({ key: `card-${c.id}`, id: c.id, title: c.title, done: c.done, total: c.total });
const itemView = (i: Item): ItemView => ({ key: `item-${i.id}`, id: i.id, text: i.text, done: i.done });

export function insertAt<T>(list: readonly T[], index: number, item: T): T[] {
  const at = Math.max(0, Math.min(index, list.length));
  return [...list.slice(0, at), item, ...list.slice(at)];
}

function setCards(cols: Cols, col: Column, cards: CardView[]): Cols {
  return { ...cols, [col]: { ...cols[col], cards } };
}

export function locate(cols: Cols, id: number): Spot | null {
  for (const col of COLUMNS) {
    const index = cols[col].cards.findIndex(c => c.id === id);
    if (index !== -1) return { col, index, card: cols[col].cards[index] };
  }
  return null;
}

function mapCard(cols: Cols, id: number, f: (c: CardView) => CardView): Cols {
  const found = locate(cols, id);
  if (found === null) return cols;
  return setCards(cols, found.col, cols[found.col].cards.map(c => (c.id === id ? f(c) : c)));
}

/** takes the card out of wherever it is and puts it at `to` */
function placeCard(cols: Cols, id: number, to: Place): Cols {
  const found = locate(cols, id);
  if (found === null) return cols;
  const without = setCards(cols, found.col, cols[found.col].cards.filter(c => c.id !== id));
  return setCards(without, to.col, insertAt(without[to.col].cards, to.index, found.card));
}

function mapChecklist(cl: Checklist | null, cardId: number, f: (items: ItemView[]) => ItemView[]): Checklist | null {
  if (cl === null || cl.cardId !== cardId) return cl;
  return { ...cl, items: f(cl.items) };
}

const NEXT: Partial<Record<Column, Column>> = { todo: "doing", doing: "done" };
const PREV: Partial<Record<Column, Column>> = { doing: "todo", done: "doing" };

/** the move a button would make, or null when the button is not shown */
export function planMove(cols: Cols, id: number, dir: Dir): Move | null {
  const found = locate(cols, id);
  if (found === null) return null;
  const from: Place = { col: found.col, index: found.index };
  if (dir === "up" || dir === "down") {
    const index = dir === "up" ? found.index - 1 : found.index + 1;
    if (index < 0 || index >= cols[found.col].cards.length) return null;
    return { id, from, to: { col: found.col, index } };
  }
  const target = dir === "right" ? NEXT[found.col] : PREV[found.col];
  if (target === undefined) return null;
  return { id, from, to: { col: target, index: cols[target].cards.length } };
}

/** whether a card may be moved into the column: it must be loaded, and Doing must have room */
export function canMoveInto(cols: Cols, col: Column): boolean {
  return cols[col].load.status === "ok" && (col !== "doing" || cols.doing.cards.length < WIP_LIMIT);
}

export function reduce(s: BoardState, a: Action): BoardState {
  switch (a.type) {
    case "columnLoading":
      return { ...s, cols: { ...s.cols, [a.col]: { load: { status: "loading" }, cards: [] } } };
    case "columnLoaded":
      return { ...s, cols: { ...s.cols, [a.col]: { load: { status: "ok" }, cards: a.cards.map(cardView) } } };
    case "columnFailed":
      return { ...s, cols: { ...s.cols, [a.col]: { load: { status: "error", message: a.message }, cards: [] } } };

    case "select":
      return {
        ...s,
        selected: a.id,
        checklist: { loadId: a.loadId, cardId: a.id, status: "loading", error: "", items: [] },
        renameError: null,
        itemError: null,
      };
    case "checklistLoaded":
      if (s.checklist === null || s.checklist.loadId !== a.loadId) return s;
      return { ...s, checklist: { ...s.checklist, status: "ok", items: a.items.map(itemView) } };
    case "checklistFailed":
      if (s.checklist === null || s.checklist.loadId !== a.loadId) return s;
      return { ...s, checklist: { ...s.checklist, status: "error", error: a.message } };

    case "move":
      return { ...s, cols: placeCard(s.cols, a.move.id, a.move.to), moveError: null };
    case "moveFailed":
      return { ...s, cols: placeCard(s.cols, a.move.id, a.move.from), moveError: a.message };

    case "renameStart":
      return { ...s, cols: mapCard(s.cols, a.id, c => ({ ...c, title: a.title })), renameError: null };
    case "renameFailed":
      return {
        ...s,
        cols: mapCard(s.cols, a.id, c => ({ ...c, title: a.previous })),
        renameError: s.selected === a.id ? a.message : s.renameError,
      };

    case "archiveStart": {
      const gone = s.selected === a.id;
      const found = locate(s.cols, a.id);
      return {
        ...s,
        cols: found === null ? s.cols : setCards(s.cols, found.col, s.cols[found.col].cards.filter(c => c.id !== a.id)),
        selected: gone ? null : s.selected,
        checklist: gone ? null : s.checklist,
        archiveError: null,
      };
    }
    case "archiveFailed":
      return {
        ...s,
        cols: setCards(s.cols, a.spot.col, insertAt(s.cols[a.spot.col].cards, a.spot.index, a.spot.card)),
        archiveError: a.message,
      };

    case "addStart":
      return {
        ...s,
        cols: setCards(s.cols, "todo", [...s.cols.todo.cards, { key: a.key, id: null, title: a.title, done: 0, total: 0 }]),
        addError: null,
      };
    case "addLanded":
      return {
        ...s,
        cols: setCards(s.cols, "todo", s.cols.todo.cards.map(c => (c.key === a.key ? { ...c, id: a.id } : c))),
      };
    case "addFailed":
      return {
        ...s,
        cols: setCards(s.cols, "todo", s.cols.todo.cards.filter(c => c.key !== a.key)),
        addError: a.message,
      };

    case "toggleStart":
      return {
        ...s,
        cols: mapCard(s.cols, a.cardId, c => ({ ...c, done: c.done + (a.done ? 1 : -1) })),
        checklist: mapChecklist(s.checklist, a.cardId, items =>
          items.map(i => (i.id === a.itemId ? { ...i, done: a.done } : i)),
        ),
        itemError: null,
      };
    case "toggleFailed":
      return {
        ...s,
        cols: mapCard(s.cols, a.cardId, c => ({ ...c, done: c.done + (a.done ? -1 : 1) })),
        checklist: mapChecklist(s.checklist, a.cardId, items =>
          items.map(i => (i.id === a.itemId ? { ...i, done: !a.done } : i)),
        ),
        itemError: s.selected === a.cardId ? a.message : s.itemError,
      };

    case "addItemStart":
      return {
        ...s,
        cols: mapCard(s.cols, a.cardId, c => ({ ...c, total: c.total + 1 })),
        checklist: mapChecklist(s.checklist, a.cardId, items => [
          ...items,
          { key: a.key, id: null, text: a.text, done: false },
        ]),
        itemError: null,
      };
    case "addItemLanded":
      return {
        ...s,
        checklist: mapChecklist(s.checklist, a.cardId, items =>
          items.map(i => (i.key === a.key ? { ...itemView(a.item), key: a.key } : i)),
        ),
      };
    case "addItemFailed":
      return {
        ...s,
        cols: mapCard(s.cols, a.cardId, c => ({ ...c, total: c.total - 1 })),
        checklist: mapChecklist(s.checklist, a.cardId, items => items.filter(i => i.key !== a.key)),
        itemError: s.selected === a.cardId ? a.message : s.itemError,
      };
  }
}
