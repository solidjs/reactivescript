import type { Card, Column, Item } from "./api";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

export type ColState =
  | { status: "loading" }
  | { status: "error"; error: string }
  | { status: "ok"; cards: Card[] };

export type ShownCard = Card & { adding?: boolean };
export type ShownCol =
  | { status: "loading" }
  | { status: "error"; error: string }
  | { status: "ok"; cards: ShownCard[] };

export type ShownItem = Item & { adding?: boolean };

/** A write sent to the server and not answered yet. */
export type Op =
  | { kind: "move"; opId: number; id: number; column: Column; index: number }
  | { kind: "add"; opId: number; tempId: number; title: string }
  | { kind: "rename"; opId: number; id: number; title: string }
  | { kind: "archive"; opId: number; id: number }
  | { kind: "toggle"; opId: number; cardId: number; itemId: number; done: boolean }
  | { kind: "addItem"; opId: number; cardId: number; tempId: number; text: string };

export type Checklist =
  | { cardId: number; status: "loading" }
  | { cardId: number; status: "error"; error: string }
  | { cardId: number; status: "ok"; items: Item[] };

type Cols = Record<Column, ColState>;
type ShownCols = Record<Column, ShownCol>;

function clamp(n: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, n));
}

function cloneCols(cols: Cols): ShownCols {
  const out = {} as ShownCols;
  for (const c of COLUMNS) {
    const s = cols[c];
    out[c] = s.status === "ok" ? { status: "ok", cards: s.cards.slice() } : s;
  }
  return out;
}

function locate(cols: ShownCols, id: number): { column: Column; index: number } | null {
  for (const c of COLUMNS) {
    const s = cols[c];
    if (s.status !== "ok") continue;
    const index = s.cards.findIndex(x => x.id === id);
    if (index >= 0) return { column: c, index };
  }
  return null;
}

function mapCard(cols: ShownCols, id: number, f: (c: ShownCard) => ShownCard) {
  const at = locate(cols, id);
  if (!at) return;
  const s = cols[at.column];
  if (s.status !== "ok") return;
  s.cards[at.index] = f(s.cards[at.index]);
}

/** Moves card `id` to `index` of `column` (in place on the copy). */
function moveIn(cols: ShownCols, id: number, column: Column, index: number) {
  const target = cols[column];
  if (target.status !== "ok") return;
  const at = locate(cols, id);
  if (!at) return;
  const from = cols[at.column];
  if (from.status !== "ok") return;
  const [card] = from.cards.splice(at.index, 1);
  target.cards.splice(clamp(index, 0, target.cards.length), 0, card);
}

function applyOp(cols: ShownCols, op: Op) {
  switch (op.kind) {
    case "move":
      moveIn(cols, op.id, op.column, op.index);
      return;
    case "add": {
      const todo = cols.todo;
      if (todo.status === "ok") todo.cards.push({ id: op.tempId, title: op.title, done: 0, total: 0, adding: true });
      return;
    }
    case "rename":
      mapCard(cols, op.id, c => ({ ...c, title: op.title }));
      return;
    case "archive": {
      const at = locate(cols, op.id);
      if (!at) return;
      const s = cols[at.column];
      if (s.status === "ok") s.cards.splice(at.index, 1);
      return;
    }
    case "toggle":
      mapCard(cols, op.cardId, c => ({ ...c, done: clamp(c.done + (op.done ? 1 : -1), 0, c.total) }));
      return;
    case "addItem":
      mapCard(cols, op.cardId, c => ({ ...c, total: c.total + 1 }));
      return;
  }
}

/** The board as shown: what the server said, with the writes still out laid over it in the order they were made. */
export function showBoard(cols: Cols, ops: Op[]): ShownCols {
  const out = cloneCols(cols);
  for (const op of ops) applyOp(out, op);
  return out;
}

export function findCard(cols: ShownCols, id: number): { column: Column; index: number; card: ShownCard } | null {
  const at = locate(cols, id);
  if (!at) return null;
  const s = cols[at.column];
  if (s.status !== "ok") return null;
  return { ...at, card: s.cards[at.index] };
}

/** The checklist as shown: what the server said, with this card's writes still out laid over it. */
export function showChecklist(items: Item[], ops: Op[], cardId: number): ShownItem[] {
  let out: ShownItem[] = items.slice();
  for (const op of ops) {
    if (op.kind === "toggle" && op.cardId === cardId) {
      out = out.map(i => (i.id === op.itemId ? { ...i, done: op.done } : i));
    } else if (op.kind === "addItem" && op.cardId === cardId) {
      out.push({ id: op.tempId, text: op.text, done: false, adding: true });
    }
  }
  return out;
}

// ---- folding accepted writes into what the server said ----

function mapBase(cols: Cols, f: (s: ShownCols) => void): Cols {
  const copy = cloneCols(cols);
  f(copy);
  const out = {} as Cols;
  for (const c of COLUMNS) {
    const s = copy[c];
    out[c] = s.status === "ok" ? { status: "ok", cards: s.cards.map(({ id, title, done, total }) => ({ id, title, done, total })) } : s;
  }
  return out;
}

export function foldMove(cols: Cols, id: number, column: Column, index: number): Cols {
  return mapBase(cols, s => moveIn(s, id, column, index));
}

export function foldAdd(cols: Cols, card: Card): Cols {
  return mapBase(cols, s => {
    if (locate(s, card.id)) return;
    const todo = s.todo;
    if (todo.status === "ok") todo.cards.push(card);
  });
}

export function foldRename(cols: Cols, id: number, title: string): Cols {
  return mapBase(cols, s => mapCard(s, id, c => ({ ...c, title })));
}

export function foldArchive(cols: Cols, id: number): Cols {
  return mapBase(cols, s => applyOp(s, { kind: "archive", opId: 0, id }));
}

export function foldCount(cols: Cols, id: number, doneDelta: number, totalDelta: number): Cols {
  return mapBase(cols, s =>
    mapCard(s, id, c => {
      const total = Math.max(0, c.total + totalDelta);
      return { ...c, total, done: clamp(c.done + doneDelta, 0, total) };
    }),
  );
}

export function isColumn(v: string): v is Column {
  return (COLUMNS as readonly string[]).includes(v);
}
