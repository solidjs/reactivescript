import type { Card, Column, Item } from "./api.js";
import type { Op, OpResult } from "./requests";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

export type Cards = Record<Column, Card[]>;

/** A card as the board shows it: the server's cards with the writes still in the air applied on top. */
export type ShownCard = { key: string; id: number | null; title: string; done: number; total: number };
export type Shown = Record<Column, ShownCard[]>;

/** A checklist item as shown. */
export type ShownItem = { key: string; id: number | null; text: string; done: boolean };

export type Direction = "left" | "right" | "up" | "down";

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

function locate<T extends { id: number | null }>(cols: Record<Column, T[]>, id: number): { column: Column; index: number } | null {
  for (const column of COLUMNS) {
    const index = cols[column].findIndex(c => c.id === id);
    if (index >= 0) return { column, index };
  }
  return null;
}

function moveIn<T extends { id: number | null }>(cols: Record<Column, T[]>, id: number, column: Column, index: number): Record<Column, T[]> {
  const at = locate(cols, id);
  if (!at) return cols;
  const card = cols[at.column][at.index];
  const next = { ...cols, [at.column]: cols[at.column].filter((_, i) => i !== at.index) };
  const target = [...next[column]];
  target.splice(clamp(index, 0, target.length), 0, card);
  next[column] = target;
  return next;
}

function mapCard<T extends { id: number | null }>(cols: Record<Column, T[]>, id: number, f: (c: T) => T): Record<Column, T[]> {
  const at = locate(cols, id);
  if (!at) return cols;
  return { ...cols, [at.column]: cols[at.column].map((c, i) => (i === at.index ? f(c) : c)) };
}

function removeCard<T extends { id: number | null }>(cols: Record<Column, T[]>, id: number): Record<Column, T[]> {
  const at = locate(cols, id);
  if (!at) return cols;
  return { ...cols, [at.column]: cols[at.column].filter((_, i) => i !== at.index) };
}

/** The board as shown: the server's cards with every pending write applied, in the order they were made. */
export type KnownItems = Readonly<Record<string, boolean>>;
export const itemKey = (cardId: number, itemId: number) => `${cardId}:${itemId}`;

/** How much a toggle to `done` changes a card's done count, from the item's state before it. */
const toggleDelta = (before: boolean, done: boolean) => (before === done ? 0 : done ? 1 : -1);

export function showBoard(cards: Cards, pending: readonly Op[], known: KnownItems): Shown {
  const chain = new Map<string, boolean>();
  let shown: Shown = {
    todo: cards.todo.map(c => ({ ...c, key: `c${c.id}` })),
    doing: cards.doing.map(c => ({ ...c, key: `c${c.id}` })),
    done: cards.done.map(c => ({ ...c, key: `c${c.id}` })),
  };
  for (const op of pending) {
    switch (op.kind) {
      case "move":
        shown = moveIn(shown, op.cardId, op.column, op.index);
        break;
      case "add":
        shown = { ...shown, [op.column]: [...shown[op.column], { key: `a${op.opId}`, id: null, title: op.title, done: 0, total: 0 }] };
        break;
      case "rename":
        shown = mapCard(shown, op.cardId, c => ({ ...c, title: op.title }));
        break;
      case "archive":
        shown = removeCard(shown, op.cardId);
        break;
      case "toggle": {
        const k = itemKey(op.cardId, op.itemId);
        const delta = toggleDelta(chain.get(k) ?? known[k] ?? !op.done, op.done);
        chain.set(k, op.done);
        shown = mapCard(shown, op.cardId, c => ({ ...c, done: clamp(c.done + delta, 0, c.total) }));
        break;
      }
      case "addItem":
        shown = mapCard(shown, op.cardId, c => ({ ...c, total: c.total + 1 }));
        break;
      case "restore":
        break;
    }
  }
  return shown;
}

export function findShown(shown: Shown, id: number): { column: Column; index: number; card: ShownCard } | null {
  const at = locate(shown, id);
  return at ? { ...at, card: shown[at.column][at.index] } : null;
}

/**
 * Where a move button takes a card, as shown, or null when it has nowhere to go or may not go there now
 * (the next column has not loaded, or Doing is at its limit).
 */
export function planMove(shown: Shown, loaded: Record<Column, boolean>, id: number, dir: Direction): { column: Column; index: number } | null {
  const at = locate(shown, id);
  if (!at) return null;
  const list = shown[at.column];
  if (dir === "up") return at.index > 0 ? { column: at.column, index: at.index - 1 } : null;
  if (dir === "down") return at.index < list.length - 1 ? { column: at.column, index: at.index + 1 } : null;
  const target = COLUMNS[COLUMNS.indexOf(at.column) + (dir === "left" ? -1 : 1)];
  if (!target || !loaded[target]) return null;
  if (target === "doing" && shown.doing.length >= WIP_LIMIT) return null;
  return { column: target, index: shown[target].length };
}

/** Whether a move button is on screen at all (it has somewhere to go). */
export function hasMoveButton(shown: Shown, column: Column, index: number, dir: Direction): boolean {
  if (dir === "up") return index > 0;
  if (dir === "down") return index < shown[column].length - 1;
  return COLUMNS[COLUMNS.indexOf(column) + (dir === "left" ? -1 : 1)] !== undefined;
}

/** The server's cards once it accepted a write. */
export function applyAccepted(cards: Cards, op: Op, result: OpResult, known: KnownItems): Cards {
  switch (result.kind) {
    case "move": {
      if (op.kind !== "move") return cards;
      const column = COLUMNS.find(c => c === result.value.column) ?? op.column;
      return moveIn(cards, op.cardId, column, result.value.index);
    }
    case "add": {
      if (op.kind !== "add" || locate(cards, result.value.id)) return cards;
      return { ...cards, [op.column]: [...cards[op.column], { id: result.value.id, title: result.value.title, done: 0, total: 0 }] };
    }
    case "rename":
      return op.kind === "rename" ? mapCard(cards, op.cardId, c => ({ ...c, title: result.value.title })) : cards;
    case "archive":
      return op.kind === "archive" ? removeCard(cards, op.cardId) : cards;
    case "toggle":
      if (op.kind !== "toggle") return cards;
      {
        const delta = toggleDelta(known[itemKey(op.cardId, op.itemId)] ?? !op.done, result.value.done);
        return mapCard(cards, op.cardId, c => ({ ...c, done: clamp(c.done + delta, 0, c.total) }));
      }
    case "addItem":
      return op.kind === "addItem" ? mapCard(cards, op.cardId, c => ({ ...c, total: c.total + 1 })) : cards;
    case "restore":
      return cards;
  }
}

/** The checklist as shown: the server's items with the pending toggles and adds of this card applied. */
export function showChecklist(items: readonly Item[], pending: readonly Op[], cardId: number): ShownItem[] {
  let shown: ShownItem[] = items.map(i => ({ ...i, key: `i${i.id}` }));
  for (const op of pending) {
    if (op.kind === "toggle" && op.cardId === cardId) shown = shown.map(i => (i.id === op.itemId ? { ...i, done: op.done } : i));
    if (op.kind === "addItem" && op.cardId === cardId) shown = [...shown, { key: `p${op.opId}`, id: null, text: op.text, done: false }];
  }
  return shown;
}

/** The server's checklist once it accepted a write to it. */
export function applyAcceptedItem(items: Item[], result: OpResult): Item[] {
  if (result.kind === "toggle") return items.map(i => (i.id === result.value.id ? { ...i, done: result.value.done } : i));
  if (result.kind === "addItem" && !items.some(i => i.id === result.value.id)) return [...items, result.value];
  return items;
}
