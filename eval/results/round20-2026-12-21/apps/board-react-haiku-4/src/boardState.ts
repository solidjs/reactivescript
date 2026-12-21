import type { Card, Column, Item } from "./api.js";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

export type ErrorField = "move" | "add" | "rename" | "archive" | "item";
export type Dir = "left" | "right" | "up" | "down";
export const DIRS: readonly Dir[] = ["left", "right", "up", "down"];

/** A card on the board. `id` is null while its add is still in the air. */
export type Entry = { key: string; id: number | null; title: string; done: number; total: number };
/** A checklist item. `id` is null while its add is still in the air. */
export type ListItem = { key: string; id: number | null; text: string; done: boolean };

export type ColumnState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; cards: Entry[] };

export type ChecklistState =
  | { status: "loading"; token: number; cardId: number }
  | { status: "error"; token: number; cardId: number; message: string }
  | { status: "ready"; token: number; cardId: number; items: ListItem[] };

export type BoardState = {
  columns: Record<Column, ColumnState>;
  selectedId: number | null;
  checklist: ChecklistState | null;
  errors: Record<ErrorField, string | null>;
};

const LOADING: ColumnState = { status: "loading" };

export const initialBoard: BoardState = {
  columns: { todo: LOADING, doing: LOADING, done: LOADING },
  selectedId: null,
  checklist: null,
  errors: { move: null, add: null, rename: null, archive: null, item: null },
};

export function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export type Place = { column: Column; index: number };
export type Found = Place & { entry: Entry };

export function lengthOf(columns: Record<Column, ColumnState>, column: Column): number {
  const c = columns[column];
  return c.status === "ready" ? c.cards.length : 0;
}

export function locate(columns: Record<Column, ColumnState>, id: number): Found | null {
  for (const column of COLUMNS) {
    const c = columns[column];
    if (c.status !== "ready") continue;
    const index = c.cards.findIndex(e => e.id === id);
    if (index !== -1) return { column, index, entry: c.cards[index] };
  }
  return null;
}

/** A column takes cards only once it has loaded, and Doing holds at most WIP_LIMIT cards. */
export function canEnter(columns: Record<Column, ColumnState>, to: Column): boolean {
  const c = columns[to];
  if (c.status !== "ready") return false;
  return to !== "doing" || c.cards.length < WIP_LIMIT;
}

export type MoveOption = { to: Column; index: number; enabled: boolean };
export type MoveOptions = Partial<Record<Dir, MoveOption>>;

/** The move buttons a card shows: only those with somewhere to go. */
export function moveOptions(columns: Record<Column, ColumnState>, from: Place): MoveOptions {
  const options: MoveOptions = {};
  const ci = COLUMNS.indexOf(from.column);
  if (ci > 0) {
    const to = COLUMNS[ci - 1];
    options.left = { to, index: lengthOf(columns, to), enabled: canEnter(columns, to) };
  }
  if (ci < COLUMNS.length - 1) {
    const to = COLUMNS[ci + 1];
    options.right = { to, index: lengthOf(columns, to), enabled: canEnter(columns, to) };
  }
  if (from.index > 0) options.up = { to: from.column, index: from.index - 1, enabled: true };
  if (from.index < lengthOf(columns, from.column) - 1) {
    options.down = { to: from.column, index: from.index + 1, enabled: true };
  }
  return options;
}

function mapCards(
  columns: Record<Column, ColumnState>,
  f: (cards: Entry[]) => Entry[],
): Record<Column, ColumnState> {
  const next: Record<Column, ColumnState> = { ...columns };
  for (const column of COLUMNS) {
    const c = columns[column];
    if (c.status === "ready") next[column] = { status: "ready", cards: f(c.cards) };
  }
  return next;
}

function takeOut(
  columns: Record<Column, ColumnState>,
  match: (e: Entry) => boolean,
): { columns: Record<Column, ColumnState>; found: Found } | null {
  for (const column of COLUMNS) {
    const c = columns[column];
    if (c.status !== "ready") continue;
    const index = c.cards.findIndex(match);
    if (index === -1) continue;
    const entry = c.cards[index];
    const ready: ColumnState = { status: "ready", cards: c.cards.filter((_, i) => i !== index) };
    return { columns: { ...columns, [column]: ready }, found: { column, index, entry } };
  }
  return null;
}

function insertAt(
  columns: Record<Column, ColumnState>,
  column: Column,
  index: number,
  entry: Entry,
): Record<Column, ColumnState> {
  const c = columns[column];
  if (c.status !== "ready") return columns;
  const cards = [...c.cards];
  cards.splice(Math.min(Math.max(index, 0), cards.length), 0, entry);
  const ready: ColumnState = { status: "ready", cards };
  return { ...columns, [column]: ready };
}

export type BoardAction =
  | { type: "columnLoading"; column: Column }
  | { type: "columnLoaded"; column: Column; cards: Card[] }
  | { type: "columnFailed"; column: Column; message: string }
  | { type: "select"; id: number; token: number }
  | { type: "checklistLoaded"; token: number; items: Item[] }
  | { type: "checklistFailed"; token: number; message: string }
  | { type: "clearError"; field: ErrorField }
  | { type: "setError"; field: ErrorField; message: string }
  | { type: "move"; id: number; column: Column; index: number }
  | { type: "addPending"; key: string; title: string }
  | { type: "addAccepted"; key: string; id: number }
  | { type: "removeByKey"; key: string }
  | { type: "rename"; id: number; title: string }
  | { type: "renameFailed"; id: number; title: string; message: string }
  | { type: "archive"; id: number }
  | { type: "archiveFailed"; found: Found; message: string }
  | { type: "toggle"; cardId: number; itemId: number; done: boolean; failure?: string }
  | { type: "addItemPending"; cardId: number; key: string; text: string }
  | { type: "addItemAccepted"; cardId: number; key: string; item: Item }
  | { type: "addItemFailed"; cardId: number; key: string; message: string };

export function boardReducer(s: BoardState, a: BoardAction): BoardState {
  switch (a.type) {
    case "columnLoading":
      return { ...s, columns: { ...s.columns, [a.column]: LOADING } };

    case "columnLoaded": {
      const cards: Entry[] = a.cards.map(c => ({ key: `card-${c.id}`, id: c.id, title: c.title, done: c.done, total: c.total }));
      const ready: ColumnState = { status: "ready", cards };
      return { ...s, columns: { ...s.columns, [a.column]: ready } };
    }

    case "columnFailed": {
      const failed: ColumnState = { status: "error", message: a.message };
      return { ...s, columns: { ...s.columns, [a.column]: failed } };
    }

    case "select":
      return {
        ...s,
        selectedId: a.id,
        checklist: { status: "loading", token: a.token, cardId: a.id },
        errors: { ...s.errors, rename: null, item: null },
      };

    case "checklistLoaded": {
      const cl = s.checklist;
      if (!cl || cl.token !== a.token) return s;
      const items: ListItem[] = a.items.map(i => ({ key: `item-${i.id}`, id: i.id, text: i.text, done: i.done }));
      return { ...s, checklist: { status: "ready", token: cl.token, cardId: cl.cardId, items } };
    }

    case "checklistFailed": {
      const cl = s.checklist;
      if (!cl || cl.token !== a.token) return s;
      return { ...s, checklist: { status: "error", token: cl.token, cardId: cl.cardId, message: a.message } };
    }

    case "clearError":
      return { ...s, errors: { ...s.errors, [a.field]: null } };

    case "setError":
      return { ...s, errors: { ...s.errors, [a.field]: a.message } };

    case "move": {
      const taken = takeOut(s.columns, e => e.id === a.id);
      if (!taken) return s;
      return { ...s, columns: insertAt(taken.columns, a.column, a.index, taken.found.entry) };
    }

    case "addPending": {
      const entry: Entry = { key: a.key, id: null, title: a.title, done: 0, total: 0 };
      return { ...s, columns: insertAt(s.columns, "todo", lengthOf(s.columns, "todo"), entry) };
    }

    case "addAccepted":
      return {
        ...s,
        columns: mapCards(s.columns, cards => cards.map(e => (e.key === a.key ? { ...e, id: a.id } : e))),
      };

    case "removeByKey": {
      const taken = takeOut(s.columns, e => e.key === a.key);
      return taken ? { ...s, columns: taken.columns } : s;
    }

    case "rename":
      return {
        ...s,
        columns: mapCards(s.columns, cards => cards.map(e => (e.id === a.id ? { ...e, title: a.title } : e))),
      };

    case "renameFailed":
      return {
        ...s,
        columns: mapCards(s.columns, cards => cards.map(e => (e.id === a.id ? { ...e, title: a.title } : e))),
        errors: s.selectedId === a.id ? { ...s.errors, rename: a.message } : s.errors,
      };

    case "archive": {
      const taken = takeOut(s.columns, e => e.id === a.id);
      return {
        ...s,
        columns: taken ? taken.columns : s.columns,
        selectedId: null,
        checklist: null,
        errors: { ...s.errors, rename: null, item: null, archive: null },
      };
    }

    case "archiveFailed":
      return {
        ...s,
        columns: insertAt(s.columns, a.found.column, a.found.index, a.found.entry),
        errors: { ...s.errors, archive: a.message },
      };

    case "toggle": {
      const cl = s.checklist;
      const checklist: ChecklistState | null =
        cl && cl.status === "ready" && cl.cardId === a.cardId
          ? { ...cl, items: cl.items.map(i => (i.id === a.itemId ? { ...i, done: a.done } : i)) }
          : cl;
      return {
        ...s,
        columns: mapCards(s.columns, cards =>
          cards.map(e => (e.id === a.cardId ? { ...e, done: e.done + (a.done ? 1 : -1) } : e)),
        ),
        checklist,
        errors: a.failure !== undefined && s.selectedId === a.cardId ? { ...s.errors, item: a.failure } : s.errors,
      };
    }

    case "addItemPending": {
      const cl = s.checklist;
      const pending: ListItem = { key: a.key, id: null, text: a.text, done: false };
      const checklist: ChecklistState | null =
        cl && cl.status === "ready" && cl.cardId === a.cardId ? { ...cl, items: [...cl.items, pending] } : cl;
      return {
        ...s,
        columns: mapCards(s.columns, cards => cards.map(e => (e.id === a.cardId ? { ...e, total: e.total + 1 } : e))),
        checklist,
      };
    }

    case "addItemAccepted": {
      const cl = s.checklist;
      if (!cl || cl.status !== "ready" || cl.cardId !== a.cardId) return s;
      const items = cl.items.map(i =>
        i.key === a.key ? { key: `item-${a.item.id}`, id: a.item.id, text: a.item.text, done: a.item.done } : i,
      );
      return { ...s, checklist: { ...cl, items } };
    }

    case "addItemFailed": {
      const cl = s.checklist;
      const checklist: ChecklistState | null =
        cl && cl.status === "ready" && cl.cardId === a.cardId
          ? { ...cl, items: cl.items.filter(i => i.key !== a.key) }
          : cl;
      return {
        ...s,
        columns: mapCards(s.columns, cards => cards.map(e => (e.id === a.cardId ? { ...e, total: e.total - 1 } : e))),
        checklist,
        errors: s.selectedId === a.cardId ? { ...s.errors, item: a.message } : s.errors,
      };
    }

    default:
      return s;
  }
}
