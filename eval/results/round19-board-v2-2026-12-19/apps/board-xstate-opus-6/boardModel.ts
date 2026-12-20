// Pure board data model: the last state the server confirmed ("base") plus a log of writes still
// settling ("ops"). What the screen shows is always base with the ops replayed on top, so a declined
// write simply drops out of the log and never undoes anything else that happened meanwhile
// (other writes, fresh loads).
import type { Card, Column, Item } from "./api";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

export type CardView = { key: string; id: number | null; title: string; done: number; total: number };
export type ItemView = { key: string; id: number | null; text: string; done: boolean };
export type BoardData = { cols: Record<Column, CardView[]>; lists: Record<number, ItemView[]> };

type OpHead = { opId: number; confirmed: boolean };
export type Op = OpHead &
  (
    | { kind: "move"; id: number; to: Column; index: number }
    | { kind: "add"; column: Column; title: string; result?: { id: number; title: string } }
    | { kind: "rename"; id: number; title: string; result?: { title: string } }
    | { kind: "archive"; id: number }
    | { kind: "toggle"; cardId: number; itemId: number; done: boolean; result?: { done: boolean } }
    | { kind: "addItem"; cardId: number; text: string; result?: Item }
  );

export const emptyBoard = (): BoardData => ({ cols: { todo: [], doing: [], done: [] }, lists: {} });

export const cardView = (c: Card): CardView => ({ key: `c${c.id}`, id: c.id, title: c.title, done: c.done, total: c.total });
export const itemView = (i: Item): ItemView => ({ key: `i${i.id}`, id: i.id, text: i.text, done: i.done });

export function findCard(data: BoardData, id: number): { column: Column; index: number; card: CardView } | null {
  for (const column of COLUMNS) {
    const index = data.cols[column].findIndex(c => c.id === id);
    if (index >= 0) return { column, index, card: data.cols[column][index] };
  }
  return null;
}

function updateCard(data: BoardData, id: number, fn: (c: CardView) => CardView): BoardData {
  const at = findCard(data, id);
  if (!at) return data;
  const list = data.cols[at.column].slice();
  list[at.index] = fn(at.card);
  return { ...data, cols: { ...data.cols, [at.column]: list } };
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** One write applied to the data; a write whose card or item is gone changes nothing. */
export function applyOp(data: BoardData, op: Op): BoardData {
  switch (op.kind) {
    case "move": {
      const at = findCard(data, op.id);
      if (!at) return data;
      const cols = { ...data.cols, [at.column]: data.cols[at.column].filter(c => c.id !== op.id) };
      const target = cols[op.to].slice();
      target.splice(clamp(op.index, 0, target.length), 0, at.card);
      cols[op.to] = target;
      return { ...data, cols };
    }
    case "add": {
      const card: CardView = op.result
        ? { key: `c${op.result.id}`, id: op.result.id, title: op.result.title, done: 0, total: 0 }
        : { key: `tmp${op.opId}`, id: null, title: op.title, done: 0, total: 0 };
      if (card.id !== null && findCard(data, card.id)) return data;
      return { ...data, cols: { ...data.cols, [op.column]: [...data.cols[op.column], card] } };
    }
    case "rename": {
      const title = op.result ? op.result.title : op.title;
      return updateCard(data, op.id, c => ({ ...c, title }));
    }
    case "archive": {
      const at = findCard(data, op.id);
      if (!at) return data;
      return { ...data, cols: { ...data.cols, [at.column]: data.cols[at.column].filter(c => c.id !== op.id) } };
    }
    case "toggle": {
      const list = data.lists[op.cardId];
      if (!list) return data;
      const index = list.findIndex(i => i.id === op.itemId);
      if (index < 0) return data;
      const done = op.result ? op.result.done : op.done;
      if (list[index].done === done) return data;
      const next = list.slice();
      next[index] = { ...list[index], done };
      const withCount = updateCard(data, op.cardId, c => ({ ...c, done: c.done + (done ? 1 : -1) }));
      return { ...withCount, lists: { ...withCount.lists, [op.cardId]: next } };
    }
    case "addItem": {
      const list = data.lists[op.cardId];
      if (!list) return data;
      const item: ItemView = op.result ? itemView(op.result) : { key: `tmp${op.opId}`, id: null, text: op.text, done: false };
      if (item.id !== null && list.some(i => i.id === item.id)) return data;
      const withCount = updateCard(data, op.cardId, c => ({ ...c, total: c.total + 1, done: c.done + (item.done ? 1 : 0) }));
      return { ...withCount, lists: { ...withCount.lists, [op.cardId]: [...list, item] } };
    }
  }
}

/** What the screen shows: the confirmed data with every write still in the log replayed on it. */
export const view = (base: BoardData, ops: readonly Op[]): BoardData => ops.reduce(applyOp, base);

/** Folds confirmed writes at the head of the log into the base, keeping the order they were made in. */
export function settle(base: BoardData, ops: readonly Op[]): { base: BoardData; ops: Op[] } {
  let next = base;
  let i = 0;
  while (i < ops.length && ops[i].confirmed) next = applyOp(next, ops[i++]);
  return { base: next, ops: ops.slice(i) };
}

export const doingCount = (data: BoardData) => data.cols.doing.length;
