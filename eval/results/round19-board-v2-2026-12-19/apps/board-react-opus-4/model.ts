import type { Card, Column, Item } from "./api.js";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

let counter = 0;
/** A fresh id for a request or an optimistic operation (call from handlers, never during render). */
export const nextId = (): number => ++counter;

export const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** A card as shown: `id` is null while the server has not yet answered its add. */
export type VCard = { key: string; id: number | null; title: string; done: number; total: number };
/** A checklist item as shown: `id` is null while the server has not yet answered its add. */
export type VItem = { key: string; id: number | null; text: string; done: boolean };

export type Cols = Record<Column, VCard[]>;
export type List = { cardId: number; items: VItem[] } | null;
export type View = { cols: Cols; list: List };

type OpBody =
  | { kind: "move"; id: number; to: Column; index: number }
  | { kind: "add"; title: string; id: number | null }
  | { kind: "rename"; id: number; title: string }
  | { kind: "archive"; id: number }
  | { kind: "toggle"; cardId: number; itemId: number; done: boolean; delta: number }
  | { kind: "addItem"; cardId: number; text: string; item: Item | null };
/** An optimistic write: shown until it is declined, or folded into the server data once it and all earlier writes are settled. */
export type Op = OpBody & { seq: number; accepted: boolean };

export const toVCard = (c: Card): VCard => ({ key: `c${c.id}`, id: c.id, title: c.title, done: c.done, total: c.total });
export const toVItem = (i: Item): VItem => ({ key: `i${i.id}`, id: i.id, text: i.text, done: i.done });

function mapCard(cols: Cols, id: number, f: (c: VCard) => VCard): Cols {
  const out = {} as Cols;
  for (const col of COLUMNS) out[col] = cols[col].map(c => (c.id === id ? f(c) : c));
  return out;
}

export function findCard(cols: Cols, id: number): { col: Column; index: number; card: VCard } | null {
  for (const col of COLUMNS) {
    const index = cols[col].findIndex(c => c.id === id);
    if (index >= 0) return { col, index, card: cols[col][index] };
  }
  return null;
}

/** Applies one write to a view. Writes are written to be safe to apply to data that may already contain them. */
export function applyOp(view: View, op: Op): View {
  const { cols, list } = view;
  switch (op.kind) {
    case "move": {
      const at = findCard(cols, op.id);
      if (!at) return view;
      const out = { ...cols, [at.col]: cols[at.col].filter(c => c.id !== op.id) };
      const target = [...out[op.to]];
      target.splice(Math.max(0, Math.min(op.index, target.length)), 0, at.card);
      out[op.to] = target;
      return { cols: out, list };
    }
    case "add": {
      if (op.id !== null && findCard(cols, op.id)) return view;
      const card: VCard = op.id === null
        ? { key: `t${op.seq}`, id: null, title: op.title, done: 0, total: 0 }
        : { key: `c${op.id}`, id: op.id, title: op.title, done: 0, total: 0 };
      return { cols: { ...cols, todo: [...cols.todo, card] }, list };
    }
    case "rename":
      return { cols: mapCard(cols, op.id, c => ({ ...c, title: op.title })), list };
    case "archive": {
      const out = {} as Cols;
      for (const col of COLUMNS) out[col] = cols[col].filter(c => c.id !== op.id);
      return { cols: out, list };
    }
    case "toggle": {
      let delta = op.delta;
      let nextList = list;
      if (list && list.cardId === op.cardId) {
        const item = list.items.find(i => i.id === op.itemId);
        if (item && item.done === op.done) delta = 0;
        nextList = { ...list, items: list.items.map(i => (i.id === op.itemId ? { ...i, done: op.done } : i)) };
      }
      const nextCols = delta ? mapCard(cols, op.cardId, c => ({ ...c, done: Math.max(0, Math.min(c.total, c.done + delta)) })) : cols;
      return { cols: nextCols, list: nextList };
    }
    case "addItem": {
      let nextList = list;
      if (list && list.cardId === op.cardId) {
        if (op.item && list.items.some(i => i.id === op.item!.id)) return view;
        const item: VItem = op.item ? toVItem(op.item) : { key: `t${op.seq}`, id: null, text: op.text, done: false };
        nextList = { ...list, items: [...list.items, item] };
      }
      return { cols: mapCard(cols, op.cardId, c => ({ ...c, total: c.total + 1 })), list: nextList };
    }
  }
}

/** Marks a write settled: a declined one is dropped; accepted ones are folded into the base in the order they were made. */
export function settleOps<B>(ops: Op[], base: B, seq: number, ok: boolean, patch: Partial<OpBody>, fold: (b: B, op: Op) => B): { ops: Op[]; base: B } {
  let next = ok
    ? ops.map(o => (o.seq === seq ? ({ ...o, ...patch, accepted: true } as Op) : o))
    : ops.filter(o => o.seq !== seq);
  let b = base;
  while (next.length && next[0].accepted) {
    b = fold(b, next[0]);
    next = next.slice(1);
  }
  return { ops: next, base: b };
}
