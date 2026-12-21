import type { Card, Item } from "../api";
import type { Result } from "../requests";

export const COLUMNS = ["todo", "doing", "done"] as const;
export type Column = (typeof COLUMNS)[number];
export const COLUMN_NAME: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

export type Dir = "left" | "right" | "up" | "down";
export const DIRS: readonly Dir[] = ["left", "right", "up", "down"];

export type CardData = { id: number; title: string; done: number; total: number };
export type ItemData = { id: number; text: string; done: boolean };

export type ColumnState = { status: "loading" | "loaded" | "failed"; error: string | null };
export type ChecklistState = { status: "loading" | "loaded" | "failed"; items: ItemData[] | null; error: string | null };

/** A server request that is in the air. Writes are also the optimistic changes shown on top of the server's state. */
export type Pending =
  | { id: number; kind: "column"; column: Column }
  | { id: number; kind: "checklist"; cardId: number }
  | { id: number; kind: "move"; cardId: number; column: Column; index: number }
  | { id: number; kind: "rename"; cardId: number; title: string }
  | { id: number; kind: "archive"; cardId: number }
  | { id: number; kind: "add"; title: string }
  | { id: number; kind: "toggle"; cardId: number; itemId: number; done: boolean }
  | { id: number; kind: "addItem"; cardId: number; text: string };

type DistOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type Draft = DistOmit<Pending, "id">;

export type Errors = { move: string | null; add: string | null; rename: string | null; item: string | null; archive: string | null };

/** The board's state: what the server last said, plus the requests in the air. */
export type BoardData = {
  columns: Record<Column, ColumnState>;
  cards: Record<Column, CardData[]>;
  checklists: Record<number, ChecklistState>;
  pending: Pending[];
};

export type BoardContext = BoardData & {
  selectedId: number | null;
  selectSeq: number;
  nextId: number;
  errors: Errors;
};

export type ShownCard = { key: string; id: number | null; title: string; done: number; total: number; column: Column };
export type ShownItem = { key: string; id: number | null; text: string; done: boolean };
export type Shown = Record<Column, ShownCard[]>;

export function initialBoard(): BoardContext {
  return {
    columns: {
      todo: { status: "loading", error: null },
      doing: { status: "loading", error: null },
      done: { status: "loading", error: null },
    },
    cards: { todo: [], doing: [], done: [] },
    checklists: {},
    pending: [],
    selectedId: null,
    selectSeq: 0,
    nextId: 1,
    errors: { move: null, add: null, rename: null, item: null, archive: null },
  };
}

/** The items of a card's checklist as the user sees them: the server's list with the requests in the air applied. */
export function showItems(b: BoardData, cardId: number): ShownItem[] | null {
  const cl = b.checklists[cardId];
  if (!cl || !cl.items) return null;
  const items: ShownItem[] = cl.items.map(i => ({ key: String(i.id), id: i.id, text: i.text, done: i.done }));
  for (const p of b.pending) {
    if (p.kind === "toggle" && p.cardId === cardId) {
      const it = items.find(i => i.id === p.itemId);
      if (it) it.done = p.done;
    }
    if (p.kind === "addItem" && p.cardId === cardId) {
      items.push({ key: `new-${p.id}`, id: null, text: p.text, done: false });
    }
  }
  return items;
}

/** The columns as the user sees them: the server's cards with the requests in the air applied, in order. */
export function showCards(b: BoardData): Shown {
  const lists: Shown = { todo: [], doing: [], done: [] };
  for (const col of COLUMNS) {
    lists[col] = b.cards[col].map(c => ({ key: String(c.id), id: c.id, title: c.title, done: c.done, total: c.total, column: col }));
  }
  for (const p of b.pending) {
    switch (p.kind) {
      case "move": {
        const at = locate(lists, p.cardId);
        if (!at) break;
        const [card] = lists[at.column].splice(at.index, 1);
        lists[p.column].splice(Math.min(p.index, lists[p.column].length), 0, { ...card, column: p.column });
        break;
      }
      case "rename": {
        const at = locate(lists, p.cardId);
        if (at) lists[at.column][at.index] = { ...lists[at.column][at.index], title: p.title };
        break;
      }
      case "archive": {
        const at = locate(lists, p.cardId);
        if (at) lists[at.column].splice(at.index, 1);
        break;
      }
      case "add":
        lists.todo.push({ key: `new-${p.id}`, id: null, title: p.title, done: 0, total: 0, column: "todo" });
        break;
      default:
        break;
    }
  }
  for (const col of COLUMNS) {
    lists[col] = lists[col].map(c => {
      const items = c.id === null ? null : showItems(b, c.id);
      return items ? { ...c, done: items.filter(i => i.done).length, total: items.length } : c;
    });
  }
  return lists;
}

function locate(lists: Shown, cardId: number): { column: Column; index: number } | null {
  for (const col of COLUMNS) {
    const index = lists[col].findIndex(c => c.id === cardId);
    if (index >= 0) return { column: col, index };
  }
  return null;
}

export type MoveOption = { column: Column; index: number; enabled: boolean };

/**
 * Where a move button sends a card: left/right to the bottom of the neighbouring column, up/down one place
 * within its column. Null when there is nowhere to go (the button is not shown). Enabled is false when the
 * target column is not loaded, or when the move would put a card into Doing while Doing is at the limit.
 */
export function moveOption(b: BoardContext, shown: Shown, cardId: number, dir: Dir): MoveOption | null {
  let from: Column | null = null;
  let pos = -1;
  for (const col of COLUMNS) {
    const i = shown[col].findIndex(c => c.id === cardId);
    if (i >= 0) { from = col; pos = i; break; }
  }
  if (from === null) return null;
  const fi = COLUMNS.indexOf(from);
  let option: { column: Column; index: number } | null = null;
  if (dir === "left" && fi > 0) option = { column: COLUMNS[fi - 1], index: shown[COLUMNS[fi - 1]].length };
  if (dir === "right" && fi < COLUMNS.length - 1) option = { column: COLUMNS[fi + 1], index: shown[COLUMNS[fi + 1]].length };
  if (dir === "up" && pos > 0) option = { column: from, index: pos - 1 };
  if (dir === "down" && pos < shown[from].length - 1) option = { column: from, index: pos + 1 };
  if (!option) return null;
  const crossesIntoDoing = option.column === "doing" && from !== "doing";
  const enabled =
    b.columns[option.column].status === "loaded" &&
    !(crossesIntoDoing && shown.doing.length >= WIP_LIMIT);
  return { ...option, enabled };
}

/** The base cards after a move: the card leaves its column and sits at `index` in `column`. */
function moveBase(cards: Record<Column, CardData[]>, cardId: number, column: Column, index: number): Record<Column, CardData[]> {
  const found = COLUMNS.flatMap(c => cards[c]).find(c => c.id === cardId);
  if (!found) return cards;
  const next = { todo: [] as CardData[], doing: [] as CardData[], done: [] as CardData[] };
  for (const col of COLUMNS) next[col] = cards[col].filter(c => c.id !== cardId);
  next[column].splice(Math.min(index, next[column].length), 0, found);
  return next;
}

function setKey<K extends PropertyKey, V>(rec: Record<K, V>, key: K, value: V): Record<K, V> {
  return { ...rec, [key]: value };
}

/** Whether a checklist must be fetched on selecting a card. */
export function needsChecklist(b: BoardData, cardId: number): boolean {
  const cl = b.checklists[cardId];
  if (cl?.status === "loading") return false;
  // Items the user has changed and the server has not answered yet: keep the list they are on.
  if (cl?.status === "loaded" && b.pending.some(p => (p.kind === "toggle" || p.kind === "addItem") && p.cardId === cardId)) return false;
  return true;
}

/** Apply the server's answer to one request: commit an accepted write, or roll back a declined one. */
export function settle(ctx: BoardContext, requestId: number, result: Result): BoardContext {
  const p = ctx.pending.find(x => x.id === requestId);
  if (!p) return ctx;
  const next: BoardContext = { ...ctx, pending: ctx.pending.filter(x => x.id !== requestId) };
  return result.ok ? commit(next, p, result.output) : decline(next, p, result.message);
}

function commit(ctx: BoardContext, p: Pending, output: unknown): BoardContext {
  switch (p.kind) {
    case "column":
      return {
        ...ctx,
        columns: setKey(ctx.columns, p.column, { status: "loaded", error: null }),
        cards: setKey(ctx.cards, p.column, (output as Card[]).map(({ id, title, done, total }) => ({ id, title, done, total }))),
      };
    case "checklist":
      return {
        ...ctx,
        checklists: setKey(ctx.checklists, p.cardId, { status: "loaded", items: output as Item[], error: null }),
      };
    case "move":
      return { ...ctx, cards: moveBase(ctx.cards, p.cardId, p.column, p.index) };
    case "rename": {
      const cards = { todo: ctx.cards.todo, doing: ctx.cards.doing, done: ctx.cards.done };
      for (const col of COLUMNS) cards[col] = cards[col].map(c => (c.id === p.cardId ? { ...c, title: p.title } : c));
      return { ...ctx, cards };
    }
    case "archive": {
      const cards = { todo: ctx.cards.todo, doing: ctx.cards.doing, done: ctx.cards.done };
      for (const col of COLUMNS) cards[col] = cards[col].filter(c => c.id !== p.cardId);
      return { ...ctx, cards };
    }
    case "add": {
      const { id } = output as { id: number };
      return { ...ctx, cards: { ...ctx.cards, todo: [...ctx.cards.todo, { id, title: p.title, done: 0, total: 0 }] } };
    }
    case "toggle": {
      const cl = ctx.checklists[p.cardId];
      if (!cl || !cl.items) return ctx;
      const items = cl.items.map(i => (i.id === p.itemId ? { ...i, done: p.done } : i));
      return { ...ctx, checklists: setKey(ctx.checklists, p.cardId, { ...cl, items }) };
    }
    case "addItem": {
      const cl = ctx.checklists[p.cardId];
      if (!cl || !cl.items) return ctx;
      const item = output as Item;
      return { ...ctx, checklists: setKey(ctx.checklists, p.cardId, { ...cl, items: [...cl.items, item] }) };
    }
  }
}

function decline(ctx: BoardContext, p: Pending, message: string): BoardContext {
  switch (p.kind) {
    case "column":
      return { ...ctx, columns: setKey(ctx.columns, p.column, { status: "failed", error: message }) };
    case "checklist": {
      const prev = ctx.checklists[p.cardId];
      return { ...ctx, checklists: setKey(ctx.checklists, p.cardId, { status: "failed", items: prev?.items ?? null, error: message }) };
    }
    case "move":
      return { ...ctx, errors: { ...ctx.errors, move: `move error: ${message}` } };
    case "rename":
      return { ...ctx, errors: { ...ctx.errors, rename: ctx.selectedId === p.cardId ? `rename error: ${message}` : ctx.errors.rename } };
    case "archive":
      return { ...ctx, errors: { ...ctx.errors, archive: `archive error: ${message}` } };
    case "add":
      return { ...ctx, errors: { ...ctx.errors, add: `add error: ${message}` } };
    case "toggle":
    case "addItem":
      return { ...ctx, errors: { ...ctx.errors, item: ctx.selectedId === p.cardId ? `item error: ${message}` : ctx.errors.item } };
  }
}
