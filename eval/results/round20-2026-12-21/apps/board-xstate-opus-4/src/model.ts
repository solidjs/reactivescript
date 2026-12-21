import type { Card, Column, Item } from "./api";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/** A write sent to the server and not answered yet. The screen shows the server's last word with these applied on top. */
export type Op =
  | { kind: "move"; opId: number; id: number; to: Column; index: number }
  | { kind: "add"; opId: number; title: string }
  | { kind: "rename"; opId: number; id: number; title: string }
  | { kind: "archive"; opId: number; id: number }
  | { kind: "toggle"; opId: number; cardId: number; itemId: number; done: boolean }
  | { kind: "addItem"; opId: number; cardId: number; text: string };

export type Columns = Record<Column, Card[]>;

export type ShownCard =
  | { kind: "card"; key: string; card: Card }
  | { kind: "adding"; key: string; title: string };

export type ShownItem =
  | { kind: "item"; key: string; item: Item }
  | { kind: "adding"; key: string; text: string };

/** item key → the done value the server last confirmed (for items with toggles out) */
export type Confirmed = Record<string, boolean>;
export const itemKey = (cardId: number, itemId: number) => `${cardId}:${itemId}`;

function removeCard(cols: Columns, id: number): { cols: Columns; card?: Card } {
  let found: Card | undefined;
  const next = {} as Columns;
  for (const c of COLUMNS) {
    next[c] = cols[c].filter(card => {
      if (card.id === id) { found = card; return false; }
      return true;
    });
  }
  return { cols: next, card: found };
}

function mapCard(cols: Columns, id: number, f: (card: Card) => Card): Columns {
  const next = {} as Columns;
  for (const c of COLUMNS) next[c] = cols[c].map(card => (card.id === id ? f(card) : card));
  return next;
}

/** Apply one board-level op (moves, renames, archives) to the columns. */
export function applyBoardOp(cols: Columns, op: Op): Columns {
  switch (op.kind) {
    case "move": {
      const { cols: without, card } = removeCard(cols, op.id);
      if (!card) return cols;
      const target = [...without[op.to]];
      target.splice(Math.max(0, Math.min(op.index, target.length)), 0, card);
      return { ...without, [op.to]: target };
    }
    case "rename":
      return mapCard(cols, op.id, card => ({ ...card, title: op.title }));
    case "archive":
      return removeCard(cols, op.id).cols;
    default:
      return cols;
  }
}

/** The board as shown: the server's columns with every pending write on top. */
export function shownBoard(base: Columns, ops: Op[], confirmed: Confirmed): Record<Column, ShownCard[]> {
  let cols = base;
  for (const op of ops) cols = applyBoardOp(cols, op);

  // checklist writes change the cards' counts
  const lastToggle = new Map<string, { cardId: number; done: boolean }>();
  const addedItems = new Map<number, number>();
  for (const op of ops) {
    if (op.kind === "toggle") lastToggle.set(itemKey(op.cardId, op.itemId), { cardId: op.cardId, done: op.done });
    if (op.kind === "addItem") addedItems.set(op.cardId, (addedItems.get(op.cardId) ?? 0) + 1);
  }
  const doneDelta = new Map<number, number>();
  for (const [key, { cardId, done }] of lastToggle) {
    const was = confirmed[key];
    if (was === undefined || was === done) continue;
    doneDelta.set(cardId, (doneDelta.get(cardId) ?? 0) + (done ? 1 : -1));
  }

  const out = {} as Record<Column, ShownCard[]>;
  for (const c of COLUMNS) {
    out[c] = cols[c].map(card => {
      const d = doneDelta.get(card.id) ?? 0;
      const t = addedItems.get(card.id) ?? 0;
      const shown = d || t ? { ...card, done: card.done + d, total: card.total + t } : card;
      return { kind: "card", key: `c${card.id}`, card: shown };
    });
  }
  for (const op of ops) if (op.kind === "add") out.todo.push({ kind: "adding", key: `a${op.opId}`, title: op.title });
  return out;
}

/** The checklist as shown: the server's items with the card's pending checklist writes on top. */
export function shownChecklist(cardId: number, base: Item[], ops: Op[]): ShownItem[] {
  const items = base.map(item => ({ ...item }));
  const out: ShownItem[] = [];
  const adding: ShownItem[] = [];
  for (const op of ops) {
    if (op.kind === "toggle" && op.cardId === cardId) {
      const item = items.find(i => i.id === op.itemId);
      if (item) item.done = op.done;
    }
    if (op.kind === "addItem" && op.cardId === cardId) adding.push({ kind: "adding", key: `a${op.opId}`, text: op.text });
  }
  for (const item of items) out.push({ kind: "item", key: `i${item.id}`, item });
  return [...out, ...adding];
}

export function findCard(board: Record<Column, ShownCard[]>, id: number): { column: Column; card: Card; index: number } | undefined {
  for (const column of COLUMNS) {
    const real = board[column].flatMap(s => (s.kind === "card" ? [s.card] : []));
    const index = real.findIndex(c => c.id === id);
    if (index >= 0) return { column, card: real[index], index };
  }
  return undefined;
}

export const realCards = (shown: ShownCard[]): Card[] => shown.flatMap(s => (s.kind === "card" ? [s.card] : []));
