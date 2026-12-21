import type { Card, Column, Item } from "./api";

export const COLUMNS: Column[] = ["todo", "doing", "done"];
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

/** A card as shown: `adding` while the server has not given it an id yet (its id is then a negative stand-in). */
export type ShownCard = Card & { adding: boolean };
export type ShownItem = Item & { adding: boolean };
export type Columns = Record<Column, ShownCard[] | null>;

/** A write the user made, shown at once and kept until the server answers. */
export type BoardOp =
  | { kind: "move"; id: number; column: Column; index: number }
  | { kind: "add"; tempId: number; title: string }
  | { kind: "rename"; id: number; title: string }
  | { kind: "archive"; id: number }
  | { kind: "toggle"; cardId: number; itemId: number; done: boolean; prev: boolean }
  | { kind: "addItem"; cardId: number; tempId: number; text: string };

export type AddOutput = { id: number; title: string };
export type RenameOutput = { id: number; title: string };

/**
 * A write in the queue. `output` is set once the server accepted it. Accepted writes at the head of the queue are
 * folded into the confirmed state; declined ones are dropped wherever they are. What is shown is the confirmed state
 * with every write still in the queue applied in the order the user made them.
 */
export type QueuedOp = BoardOp & { opId: number; accepted: boolean; output?: unknown };

function findCard(columns: Columns, id: number): { column: Column; index: number } | null {
  for (const column of COLUMNS) {
    const cards = columns[column];
    const index = cards ? cards.findIndex(c => c.id === id) : -1;
    if (index >= 0) return { column, index };
  }
  return null;
}

function mapCard(columns: Columns, id: number, f: (c: ShownCard) => ShownCard): Columns {
  const at = findCard(columns, id);
  if (!at) return columns;
  const cards = columns[at.column]!.slice();
  cards[at.index] = f(cards[at.index]);
  return { ...columns, [at.column]: cards };
}

const bit = (b: boolean) => (b ? 1 : 0);

export function applyToColumns(columns: Columns, op: QueuedOp): Columns {
  switch (op.kind) {
    case "move": {
      const at = findCard(columns, op.id);
      const target = columns[op.column];
      if (!at || !target) return columns;
      const card = columns[at.column]![at.index];
      const next = { ...columns, [at.column]: columns[at.column]!.filter(c => c.id !== op.id) };
      const into = next[op.column]!.slice();
      into.splice(Math.max(0, Math.min(op.index, into.length)), 0, card);
      next[op.column] = into;
      return next;
    }
    case "add": {
      const todo = columns.todo;
      if (!todo) return columns;
      if (op.accepted) {
        const out = op.output as AddOutput;
        if (findCard(columns, out.id)) return columns;
        return { ...columns, todo: [...todo, { id: out.id, title: out.title, done: 0, total: 0, adding: false }] };
      }
      return { ...columns, todo: [...todo, { id: op.tempId, title: op.title, done: 0, total: 0, adding: true }] };
    }
    case "rename": {
      const title = op.accepted ? ((op.output as RenameOutput | undefined)?.title ?? op.title) : op.title;
      return mapCard(columns, op.id, c => ({ ...c, title }));
    }
    case "archive": {
      const at = findCard(columns, op.id);
      if (!at) return columns;
      return { ...columns, [at.column]: columns[at.column]!.filter(c => c.id !== op.id) };
    }
    case "toggle": {
      const delta = bit(op.done) - bit(op.prev);
      return mapCard(columns, op.cardId, c => ({ ...c, done: c.done + delta }));
    }
    case "addItem": {
      const done = op.accepted ? bit((op.output as Item).done) : 0;
      return mapCard(columns, op.cardId, c => ({ ...c, total: c.total + 1, done: c.done + done }));
    }
  }
}

export function applyToItems(items: ShownItem[], op: QueuedOp): ShownItem[] {
  switch (op.kind) {
    case "toggle":
      return items.map(i => (i.id === op.itemId ? { ...i, done: op.done } : i));
    case "addItem": {
      if (op.accepted) {
        const out = op.output as Item;
        if (items.some(i => i.id === out.id)) return items;
        return [...items, { id: out.id, text: out.text, done: out.done, adding: false }];
      }
      return [...items, { id: op.tempId, text: op.text, done: false, adding: true }];
    }
    default:
      return items;
  }
}

const itemOp = (op: QueuedOp, cardId: number) => (op.kind === "toggle" || op.kind === "addItem") && op.cardId === cardId;

export function shownColumns(base: Columns, ops: QueuedOp[]): Columns {
  return ops.reduce(applyToColumns, base);
}

export function shownItems(base: ShownItem[], cardId: number, ops: QueuedOp[]): ShownItem[] {
  return ops.filter(op => itemOp(op, cardId)).reduce(applyToItems, base);
}

/** Fold the accepted writes at the head of the queue into the confirmed state. */
export function fold(
  base: Columns,
  checklist: { cardId: number; items: ShownItem[] } | null,
  ops: QueuedOp[],
): { base: Columns; checklist: { cardId: number; items: ShownItem[] } | null; ops: QueuedOp[] } {
  let i = 0;
  while (i < ops.length && ops[i].accepted) {
    const op = ops[i];
    base = applyToColumns(base, op);
    if (checklist && itemOp(op, checklist.cardId)) checklist = { ...checklist, items: applyToItems(checklist.items, op) };
    i++;
  }
  return { base, checklist, ops: i ? ops.slice(i) : ops };
}

/** Drop a declined write. A later toggle of the same item now starts from where the declined one started. */
export function drop(ops: QueuedOp[], opId: number): QueuedOp[] {
  const index = ops.findIndex(op => op.opId === opId);
  if (index < 0) return ops;
  const gone = ops[index];
  const rest = ops.filter(op => op.opId !== opId);
  if (gone.kind === "toggle") {
    const next = rest.findIndex((op, j) => j >= index && op.kind === "toggle" && op.cardId === gone.cardId && op.itemId === gone.itemId);
    if (next >= 0) rest[next] = { ...(rest[next] as QueuedOp & { kind: "toggle" }), prev: gone.prev };
  }
  return rest;
}

export function locate(columns: Columns, id: number) {
  return findCard(columns, id);
}
