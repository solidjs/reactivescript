// Pure board model: the server's last known state (`base`) plus the writes still in flight or not yet folded (`ops`).
// What the page shows is always `ops` applied in order on top of `base`, so one write settling (or being declined)
// never disturbs the optimistic effect of another.
import type { Card, Column, Item } from "./api";

export const COLUMNS: Column[] = ["todo", "doing", "done"];
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

export type ViewCard = {
  key: string;
  id: number | null;
  title: string;
  done: number;
  total: number;
  adding: boolean;
};

export type ViewItem = {
  key: string;
  id: number | null;
  text: string;
  done: boolean;
  adding: boolean;
};

export type BoardData = {
  cards: Record<Column, ViewCard[]>;
  /** checklists seen for cards, by card id */
  items: Record<number, ViewItem[]>;
};

export type Op =
  | { kind: "move"; seq: number; confirmed: boolean; id: number; column: Column; index: number }
  | { kind: "add"; seq: number; confirmed: boolean; column: Column; title: string; result?: { id: number; title: string } }
  | { kind: "archive"; seq: number; confirmed: boolean; id: number }
  | { kind: "rename"; seq: number; confirmed: boolean; id: number; title: string; result?: { title: string } }
  | { kind: "toggle"; seq: number; confirmed: boolean; cardId: number; itemId: number; done: boolean; result?: { done: boolean } }
  | { kind: "addItem"; seq: number; confirmed: boolean; cardId: number; text: string; result?: Item };

export type OpRequest = Op extends infer O ? (O extends Op ? Omit<O, "seq" | "confirmed" | "result"> : never) : never;

export const emptyBoard = (): BoardData => ({ cards: { todo: [], doing: [], done: [] }, items: {} });

export const toViewCard = (c: Card): ViewCard => ({
  key: `c${c.id}`,
  id: c.id,
  title: c.title,
  done: c.done,
  total: c.total,
  adding: false,
});

export const toViewItem = (i: Item): ViewItem => ({ key: `i${i.id}`, id: i.id, text: i.text, done: i.done, adding: false });

export function findCard(data: BoardData, id: number): { column: Column; index: number; card: ViewCard } | null {
  for (const column of COLUMNS) {
    const index = data.cards[column].findIndex(c => c.id === id);
    if (index >= 0) return { column, index, card: data.cards[column][index] };
  }
  return null;
}

function updateCard(data: BoardData, id: number, fn: (c: ViewCard) => ViewCard): BoardData {
  const found = findCard(data, id);
  if (!found) return data;
  const list = data.cards[found.column].slice();
  list[found.index] = fn(found.card);
  return { ...data, cards: { ...data.cards, [found.column]: list } };
}

const doneCount = (items: ViewItem[]) => items.filter(i => i.done).length;

/** apply one write (optimistically if not confirmed, with the server's answer if confirmed) */
export function applyOp(data: BoardData, op: Op): BoardData {
  switch (op.kind) {
    case "move": {
      const found = findCard(data, op.id);
      if (!found) return data;
      const cards = { ...data.cards };
      cards[found.column] = cards[found.column].filter(c => c.id !== op.id);
      const target = cards[op.column].slice();
      target.splice(Math.max(0, Math.min(op.index, target.length)), 0, found.card);
      cards[op.column] = target;
      return { ...data, cards };
    }
    case "add": {
      let card: ViewCard;
      if (op.confirmed && op.result) {
        const id = op.result.id;
        if (findCard(data, id)) return data;
        card = { key: `c${id}`, id, title: op.result.title, done: 0, total: 0, adding: false };
      } else {
        card = { key: `tmp${op.seq}`, id: null, title: op.title, done: 0, total: 0, adding: true };
      }
      return { ...data, cards: { ...data.cards, [op.column]: [...data.cards[op.column], card] } };
    }
    case "archive": {
      const found = findCard(data, op.id);
      if (!found) return data;
      return { ...data, cards: { ...data.cards, [found.column]: data.cards[found.column].filter(c => c.id !== op.id) } };
    }
    case "rename": {
      const title = op.confirmed && op.result ? op.result.title : op.title;
      return updateCard(data, op.id, c => ({ ...c, title }));
    }
    case "toggle": {
      const items = data.items[op.cardId];
      if (!items) return data;
      const index = items.findIndex(i => i.id === op.itemId);
      if (index < 0) return data;
      const value = op.confirmed && op.result ? op.result.done : op.done;
      if (items[index].done === value) return data;
      const next = items.slice();
      next[index] = { ...next[index], done: value };
      const withItems = { ...data, items: { ...data.items, [op.cardId]: next } };
      return updateCard(withItems, op.cardId, c => ({ ...c, done: c.done + (value ? 1 : -1) }));
    }
    case "addItem": {
      const items = data.items[op.cardId] ?? [];
      let item: ViewItem;
      if (op.confirmed && op.result) {
        const id = op.result.id;
        if (items.some(i => i.id === id)) return data;
        item = toViewItem(op.result);
      } else {
        item = { key: `tmp${op.seq}`, id: null, text: op.text, done: false, adding: true };
      }
      const withItems = { ...data, items: { ...data.items, [op.cardId]: [...items, item] } };
      return updateCard(withItems, op.cardId, c => ({ ...c, total: c.total + 1, done: c.done + (item.done ? 1 : 0) }));
    }
  }
}

export const view = (base: BoardData, ops: Op[]): BoardData => ops.reduce(applyOp, base);

/** fold the settled writes at the front of the queue into the base, keeping the order they were made in */
export function fold(base: BoardData, ops: Op[]): { base: BoardData; ops: Op[] } {
  let i = 0;
  let next = base;
  while (i < ops.length && ops[i].confirmed) next = applyOp(next, ops[i++]);
  return { base: next, ops: ops.slice(i) };
}

/** a freshly fetched checklist becomes the base; a card whose checklist we saw before follows the change in counts */
export function withChecklist(base: BoardData, cardId: number, fetched: Item[]): BoardData {
  const items = fetched.map(toViewItem);
  const old = base.items[cardId];
  const next = { ...base, items: { ...base.items, [cardId]: items } };
  if (!old) return next;
  const dDone = doneCount(items) - doneCount(old);
  const dTotal = items.length - old.length;
  if (!dDone && !dTotal) return next;
  return updateCard(next, cardId, c => ({ ...c, done: c.done + dDone, total: c.total + dTotal }));
}

export function withColumn(base: BoardData, column: Column, cards: Card[]): BoardData {
  return { ...base, cards: { ...base.cards, [column]: cards.map(toViewCard) } };
}

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));
