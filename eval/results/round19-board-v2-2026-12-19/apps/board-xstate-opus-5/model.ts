import type { Card, Column, Item } from "./api.js";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

/**
 * Tickets order fetches and accepted writes in time. A fetch's data is older than an accepted write when the fetch's
 * ticket is lower than the write's: such data may not show the write yet, so the write is still laid over it.
 */
let lastTicket = 0;
export const nextTicket = () => ++lastTicket;
/** a write still in flight: laid over any data */
export const PENDING = Number.POSITIVE_INFINITY;

export const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

type OpBase = { opId: number; accepted: number };
export type MoveOp = OpBase & { kind: "move"; id: number; from: Column; to: Column; index: number };
export type RenameOp = OpBase & { kind: "rename"; id: number; title: string };
export type ArchiveOp = OpBase & { kind: "archive"; id: number; from: Column };
export type AddCardOp = OpBase & { kind: "addCard"; title: string; id: number | null };
export type ToggleOp = OpBase & { kind: "toggle"; cardId: number; itemId: number; done: boolean; from: boolean };
export type AddItemOp = OpBase & { kind: "addItem"; cardId: number; text: string; item: Item | null };
export type Op = MoveOp | RenameOp | ArchiveOp | AddCardOp | ToggleOp | AddItemOp;

export type Source<T> = { data: T; ticket: number };
export type Placeholder = { opId: number; label: string };
export type BoardView = { cards: Record<Column, Card[]>; adding: Placeholder[] };

export function locate(cards: Record<Column, Card[]>, id: number): { column: Column; index: number } | null {
  for (const column of COLUMNS) {
    const index = cards[column].findIndex(c => c.id === id);
    if (index >= 0) return { column, index };
  }
  return null;
}

/** The board as shown: the server's columns with the writes still in flight (or not yet seen by a fetch) laid over. */
export function deriveBoard(cols: Record<Column, Source<Card[]>>, ops: readonly Op[]): BoardView {
  const cards: Record<Column, Card[]> = { todo: [...cols.todo.data], doing: [...cols.doing.data], done: [...cols.done.data] };
  const adding: Placeholder[] = [];
  const stale = (column: Column, op: Op) => cols[column].ticket < op.accepted;
  const mapCard = (op: Op, id: number, fn: (c: Card) => Card) => {
    for (const column of COLUMNS) if (stale(column, op)) cards[column] = cards[column].map(c => (c.id === id ? fn(c) : c));
  };
  for (const op of ops) {
    switch (op.kind) {
      case "move": {
        if (stale(op.to, op)) {
          const at = locate(cards, op.id);
          if (!at) break;
          const card = cards[at.column][at.index];
          for (const column of COLUMNS) cards[column] = cards[column].filter(c => c.id !== op.id);
          const list = cards[op.to];
          list.splice(Math.min(op.index, list.length), 0, card);
        } else if (cards[op.to].some(c => c.id === op.id)) {
          for (const column of COLUMNS) if (column !== op.to) cards[column] = cards[column].filter(c => c.id !== op.id);
        }
        break;
      }
      case "rename":
        mapCard(op, op.id, c => ({ ...c, title: op.title }));
        break;
      case "archive":
        for (const column of COLUMNS) if (stale(column, op)) cards[column] = cards[column].filter(c => c.id !== op.id);
        break;
      case "addCard":
        if (op.accepted === PENDING) adding.push({ opId: op.opId, label: op.title });
        else if (op.id !== null && stale("todo", op) && !locate(cards, op.id))
          cards.todo = [...cards.todo, { id: op.id, title: op.title, done: 0, total: 0 }];
        break;
      case "toggle":
        mapCard(op, op.cardId, c => ({ ...c, done: Math.max(0, Math.min(c.total, c.done + Number(op.done) - Number(op.from))) }));
        break;
      case "addItem":
        mapCard(op, op.cardId, c => ({ ...c, total: c.total + 1 }));
        break;
    }
  }
  return { cards, adding };
}

export type ChecklistView = { items: Item[]; adding: Placeholder[] };

/** The selected card's checklist as shown, with its item writes laid over. */
export function deriveChecklist(cardId: number, src: Source<Item[]>, ops: readonly Op[]): ChecklistView {
  let items = src.data;
  const adding: Placeholder[] = [];
  for (const op of ops) {
    if (op.kind === "toggle" && op.cardId === cardId && src.ticket < op.accepted) {
      items = items.map(i => (i.id === op.itemId ? { ...i, done: op.done } : i));
    } else if (op.kind === "addItem" && op.cardId === cardId) {
      if (op.accepted === PENDING) adding.push({ opId: op.opId, label: op.text });
      else if (op.item && src.ticket < op.accepted && !items.some(i => i.id === op.item?.id)) items = [...items, op.item];
    }
  }
  return { items, adding };
}
