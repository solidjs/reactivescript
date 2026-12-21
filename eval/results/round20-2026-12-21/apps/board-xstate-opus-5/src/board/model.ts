import type { Card, Column, Item } from "../api";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

export type Direction = "left" | "right" | "up" | "down";

/** A write the page has sent and the server has not answered yet. */
export type Op =
  | { kind: "move"; opId: number; id: number; to: Column; index: number; cols: Column[] }
  | { kind: "rename"; opId: number; id: number; title: string; cols: Column[] }
  | { kind: "archive"; opId: number; id: number; cols: Column[] }
  | { kind: "add"; opId: number; title: string; cols: Column[] }
  | { kind: "toggle"; opId: number; cardId: number; itemId: number; done: boolean; prev: boolean; cols: Column[] }
  | { kind: "addItem"; opId: number; cardId: number; text: string; cols: Column[] };

export type OpResult =
  | { kind: "move"; column: Column; index: number }
  | { kind: "rename"; title: string }
  | { kind: "archive" }
  | { kind: "add"; id: number; title: string }
  | { kind: "toggle"; done: boolean }
  | { kind: "addItem"; item: Item };

export type ViewCard = {
  key: string;
  /** null while the card is being added */
  id: number | null;
  title: string;
  done: number;
  total: number;
};

export type ViewItem = { key: string; id: number | null; text: string; done: boolean };

export type Columns<T> = Record<Column, T[]>;

const isColumn = (c: string): c is Column => c === "todo" || c === "doing" || c === "done";

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function findCard<T extends { id: number | null }>(cols: Columns<T>, id: number): { col: Column; index: number } | null {
  for (const col of COLUMNS) {
    const index = cols[col].findIndex(c => c.id === id);
    if (index >= 0) return { col, index };
  }
  return null;
}

function cloneCols<T>(cols: Columns<T>): Columns<T> {
  return { todo: [...cols.todo], doing: [...cols.doing], done: [...cols.done] };
}

/** Moves card `id` to position `index` of `to` (clamped); returns the columns unchanged when the card is not there. */
function placeCard<T extends { id: number | null }>(cols: Columns<T>, id: number, to: Column, index: number): Columns<T> {
  const at = findCard(cols, id);
  if (!at) return cols;
  const next = cloneCols(cols);
  const [card] = next[at.col].splice(at.index, 1);
  next[to].splice(Math.max(0, Math.min(index, next[to].length)), 0, card);
  return next;
}

/** The last-known server value of an item, falling back to what it showed before the first pending toggle. */
function baseItemDone(itemDone: Record<number, boolean>, ops: readonly Op[], itemId: number): boolean {
  if (itemId in itemDone) return itemDone[itemId];
  const first = ops.find(o => o.kind === "toggle" && o.itemId === itemId);
  return first?.kind === "toggle" ? first.prev : false;
}

/** The board as shown: the server's cards with every pending write laid over them, in the order they were made. */
export function viewColumns(base: Columns<Card>, ops: readonly Op[], itemDone: Record<number, boolean>): Columns<ViewCard> {
  const toView = (c: Card): ViewCard => ({ key: `c${c.id}`, id: c.id, title: c.title, done: c.done, total: c.total });
  let cols: Columns<ViewCard> = { todo: base.todo.map(toView), doing: base.doing.map(toView), done: base.done.map(toView) };

  for (const op of ops) {
    switch (op.kind) {
      case "move":
        cols = placeCard(cols, op.id, op.to, op.index);
        break;
      case "rename": {
        const at = findCard(cols, op.id);
        if (at) {
          cols = cloneCols(cols);
          cols[at.col][at.index] = { ...cols[at.col][at.index], title: op.title };
        }
        break;
      }
      case "archive": {
        const at = findCard(cols, op.id);
        if (at) {
          cols = cloneCols(cols);
          cols[at.col].splice(at.index, 1);
        }
        break;
      }
      case "add":
        cols = cloneCols(cols);
        cols.todo.push({ key: `t${op.opId}`, id: null, title: op.title, done: 0, total: 0 });
        break;
      default:
        break;
    }
  }

  // Checklist writes change the cards' counts.
  const doneDelta = new Map<number, number>();
  const totalDelta = new Map<number, number>();
  const lastToggle = new Map<number, Extract<Op, { kind: "toggle" }>>();
  for (const op of ops) {
    if (op.kind === "toggle") lastToggle.set(op.itemId, op);
    if (op.kind === "addItem") totalDelta.set(op.cardId, (totalDelta.get(op.cardId) ?? 0) + 1);
  }
  for (const [itemId, op] of lastToggle) {
    const d = Number(op.done) - Number(baseItemDone(itemDone, ops, itemId));
    if (d) doneDelta.set(op.cardId, (doneDelta.get(op.cardId) ?? 0) + d);
  }
  if (doneDelta.size || totalDelta.size) {
    const adjust = (c: ViewCard): ViewCard =>
      c.id !== null && (doneDelta.has(c.id) || totalDelta.has(c.id))
        ? { ...c, done: c.done + (doneDelta.get(c.id) ?? 0), total: c.total + (totalDelta.get(c.id) ?? 0) }
        : c;
    cols = { todo: cols.todo.map(adjust), doing: cols.doing.map(adjust), done: cols.done.map(adjust) };
  }
  return cols;
}

/** The selected card's checklist as shown. */
export function viewChecklist(cardId: number, items: readonly Item[], ops: readonly Op[]): ViewItem[] {
  const rows: ViewItem[] = items.map(i => ({ key: `i${i.id}`, id: i.id, text: i.text, done: i.done }));
  for (const op of ops) {
    if (op.kind === "toggle" && op.cardId === cardId) {
      const index = rows.findIndex(r => r.id === op.itemId);
      if (index >= 0) rows[index] = { ...rows[index], done: op.done };
    } else if (op.kind === "addItem" && op.cardId === cardId) {
      rows.push({ key: `t${op.opId}`, id: null, text: op.text, done: false });
    }
  }
  return rows;
}

export function locate(cols: Columns<ViewCard>, id: number): { col: Column; index: number } | null {
  return findCard(cols, id);
}

export const doingFull = (cols: Columns<ViewCard>) => cols.doing.length >= WIP_LIMIT;

/**
 * Where a move button sends a card, or null when it has nowhere to go. `blocked` is set when it has somewhere to go
 * but may not go now (the column over is full or not loaded).
 */
export function moveTarget(
  cols: Columns<ViewCard>,
  ready: Record<Column, boolean>,
  id: number,
  dir: Direction,
): { to: Column; index: number; blocked: boolean } | null {
  const at = findCard(cols, id);
  if (!at) return null;
  const ci = COLUMNS.indexOf(at.col);
  if (dir === "up" || dir === "down") {
    const index = dir === "up" ? at.index - 1 : at.index + 1;
    if (index < 0 || index >= cols[at.col].length) return null;
    return { to: at.col, index, blocked: false };
  }
  const to = COLUMNS[dir === "left" ? ci - 1 : ci + 1];
  if (!to) return null;
  const blocked = !ready[to] || (to === "doing" && doingFull(cols));
  return { to, index: cols[to].length, blocked };
}

// What an accepted write does to the server's cards as last known.

export function acceptMove(base: Columns<Card>, id: number, result: { column: string; index: number }, fallback: Column): Columns<Card> {
  const to = isColumn(result.column) ? result.column : fallback;
  return placeCard(base, id, to, result.index);
}

export function mapCard(base: Columns<Card>, id: number, f: (c: Card) => Card): Columns<Card> {
  const at = findCard(base, id);
  if (!at) return base;
  const next = cloneCols(base);
  next[at.col][at.index] = f(next[at.col][at.index]);
  return next;
}

export function removeCard(base: Columns<Card>, id: number): Columns<Card> {
  const at = findCard(base, id);
  if (!at) return base;
  const next = cloneCols(base);
  next[at.col].splice(at.index, 1);
  return next;
}

export function appendCard(base: Columns<Card>, col: Column, card: Card): Columns<Card> {
  if (findCard(base, card.id)) return base;
  const next = cloneCols(base);
  next[col].push(card);
  return next;
}

export function toggleBaseDelta(itemDone: Record<number, boolean>, ops: readonly Op[], itemId: number, done: boolean): number {
  return Number(done) - Number(baseItemDone(itemDone, ops, itemId));
}
