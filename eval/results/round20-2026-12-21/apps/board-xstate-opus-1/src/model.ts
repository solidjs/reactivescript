import type { Card, Column, Item } from "./api.js";

export type { Card, Column, Item };

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

/** A write the server has not answered yet. `seq` orders writes and names their actors. */
export type Op =
  | { kind: "move"; seq: number; cardId: number; column: Column; index: number }
  | { kind: "add"; seq: number; column: Column; title: string }
  | { kind: "rename"; seq: number; cardId: number; title: string }
  | { kind: "archive"; seq: number; cardId: number }
  | { kind: "toggle"; seq: number; cardId: number; itemId: number; done: boolean }
  | { kind: "addItem"; seq: number; cardId: number; text: string }
  | { kind: "restore"; seq: number; cardId: number };

/** What the server answered for an accepted write. */
export type WriteResult =
  | { kind: "move"; column: string; index: number }
  | { kind: "add"; id: number; title: string }
  | { kind: "rename"; title: string }
  | { kind: "archive" }
  | { kind: "toggle"; done: boolean }
  | { kind: "addItem"; item: Item }
  | { kind: "restore" };

export function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "request failed";
}

/**
 * Writes to the same thing (one card's position, one card's title, one item) can be answered out of order. Each
 * accepted write records its sequence number under its key; an older write to the same key is then out of date,
 * both for what is shown and for what is folded into the server state.
 */
export function opKey(op: Op): string | null {
  switch (op.kind) {
    case "move": return `move:${op.cardId}`;
    case "rename": return `rename:${op.cardId}`;
    case "toggle": return `toggle:${op.cardId}:${op.itemId}`;
    default: return null;
  }
}

export function isStale(op: Op, folded: Record<string, number>): boolean {
  const key = opKey(op);
  if (key === null) return false;
  const last = folded[key];
  return last !== undefined && last > op.seq;
}

// ---------------------------------------------------------------------------------------------------------------
// The view: what the server last said, with the writes still out applied on top, in the order they were made.

export type ViewCard = {
  key: string;
  id: number | null;
  title: string;
  done: number;
  total: number;
  adding: boolean;
};

export type ViewItem = { key: string; id: number | null; text: string; done: boolean; adding: boolean };

export type BoardData = {
  base: Record<Column, Card[]>;
  lists: Record<number, Item[]>;
  ops: Op[];
  folded: Record<string, number>;
};

export function listView(data: BoardData, cardId: number): ViewItem[] | null {
  const base = data.lists[cardId];
  if (!base) return null;
  const items: ViewItem[] = base.map(i => ({ key: `i${i.id}`, id: i.id, text: i.text, done: i.done, adding: false }));
  for (const op of data.ops) {
    if (isStale(op, data.folded)) continue;
    if (op.kind === "toggle" && op.cardId === cardId) {
      const at = items.findIndex(i => i.id === op.itemId);
      if (at >= 0) items[at] = { ...items[at], done: op.done };
    } else if (op.kind === "addItem" && op.cardId === cardId) {
      items.push({ key: `t${op.seq}`, id: null, text: op.text, done: false, adding: true });
    }
  }
  return items;
}

export function boardView(data: BoardData): Record<Column, ViewCard[]> {
  const cols: Record<Column, ViewCard[]> = { todo: [], doing: [], done: [] };
  for (const c of COLUMNS) {
    cols[c] = data.base[c].map(card => ({ key: `c${card.id}`, id: card.id, title: card.title, done: card.done, total: card.total, adding: false }));
  }
  const find = (id: number): [Column, number] | null => {
    for (const c of COLUMNS) {
      const at = cols[c].findIndex(card => card.id === id);
      if (at >= 0) return [c, at];
    }
    return null;
  };
  for (const op of data.ops) {
    if (isStale(op, data.folded)) continue;
    switch (op.kind) {
      case "move": {
        const where = find(op.cardId);
        if (!where) break;
        const [card] = cols[where[0]].splice(where[1], 1);
        const target = cols[op.column];
        target.splice(Math.min(op.index, target.length), 0, card);
        break;
      }
      case "add":
        cols[op.column].push({ key: `t${op.seq}`, id: null, title: op.title, done: 0, total: 0, adding: true });
        break;
      case "rename": {
        const where = find(op.cardId);
        if (where) cols[where[0]][where[1]] = { ...cols[where[0]][where[1]], title: op.title };
        break;
      }
      case "archive": {
        const where = find(op.cardId);
        if (where) cols[where[0]].splice(where[1], 1);
        break;
      }
      default:
        break;
    }
  }
  // A card whose checklist is known counts it, writes still out included.
  for (const c of COLUMNS) {
    cols[c] = cols[c].map(card => {
      if (card.id === null) return card;
      const items = listView(data, card.id);
      if (!items) return card;
      return { ...card, done: items.filter(i => i.done).length, total: items.length };
    });
  }
  return cols;
}

export function locate(cols: Record<Column, ViewCard[]>, id: number): { column: Column; index: number; card: ViewCard } | null {
  for (const column of COLUMNS) {
    const index = cols[column].findIndex(c => c.id === id);
    if (index >= 0) return { column, index, card: cols[column][index] };
  }
  return null;
}

export type Direction = "left" | "right" | "up" | "down";

/**
 * Where a move button sends a card, or null when it has nowhere to go (not shown) — and whether it is blocked for now
 * (shown, disabled): the column it goes to has not loaded, or it would put a fourth card in Doing.
 */
export function moveTarget(
  cols: Record<Column, ViewCard[]>,
  ready: Record<Column, boolean>,
  column: Column,
  index: number,
  dir: Direction,
): { column: Column; index: number; blocked: boolean } | null {
  const at = COLUMNS.indexOf(column);
  if (dir === "left" || dir === "right") {
    const next = COLUMNS[dir === "left" ? at - 1 : at + 1];
    if (!next) return null;
    const blocked = !ready[column] || !ready[next] || (next === "doing" && cols.doing.length >= WIP_LIMIT);
    return { column: next, index: cols[next].length, blocked };
  }
  const to = dir === "up" ? index - 1 : index + 1;
  if (to < 0 || to >= cols[column].length) return null;
  return { column, index: to, blocked: !ready[column] };
}
