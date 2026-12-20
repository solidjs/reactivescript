import type { Card, Column, Item } from "./api.js";
import type { WriteRequest, WriteResult } from "./writes";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

export type ColumnStatus = "loading" | "error" | "ready";
export type ColumnData = { status: ColumnStatus; cards: Card[]; error: string | null };
export type Columns = Record<Column, ColumnData>;

/** The selected card's checklist as the server last gave it. */
export type Checklist = { cardId: number; items: Item[] };

type BoardRequest = Exclude<WriteRequest, { kind: "restore" }>;
/** A write sent to the server and not answered yet; the screen shows it on top of what the server last said. */
export type BoardOp = BoardRequest & { opId: number };

export type Direction = "left" | "right" | "up" | "down";

export type ShownCard = { key: string; id: number | null; title: string; done: number; total: number };
export type ShownColumn = { column: Column; status: ColumnStatus; error: string | null; cards: ShownCard[] };
export type ShownItem = { key: string; id: number | null; text: string; done: boolean };

export type BoardState = {
  columns: Columns;
  ops: BoardOp[];
  checklist: Checklist | null;
  selectedId: number | null;
};

export const isColumn = (value: unknown): value is Column => COLUMNS.includes(value as Column);

export function setColumn(columns: Columns, column: Column, data: ColumnData): Columns {
  return { ...columns, [column]: data };
}

function baseItemDone(checklist: Checklist | null, cardId: number, itemId: number): boolean | undefined {
  if (!checklist || checklist.cardId !== cardId) return undefined;
  return checklist.items.find(i => i.id === itemId)?.done;
}

/** What a toggle's item was before any pending toggle of it, as best known. */
function itemBase(state: BoardState, cardId: number, itemId: number): boolean | undefined {
  const known = baseItemDone(state.checklist, cardId, itemId);
  if (known !== undefined) return known;
  const first = state.ops.find(o => o.kind === "toggle" && o.cardId === cardId && o.itemId === itemId);
  return first && first.kind === "toggle" ? first.prev : undefined;
}

/** How the pending checklist writes change each card's done/total. */
function checklistDeltas(state: BoardState): Map<number, { done: number; total: number }> {
  const perCard = new Map<number, { base: Map<number, boolean>; now: Map<number, boolean>; added: number }>();
  for (const op of state.ops) {
    if (op.kind !== "toggle" && op.kind !== "addItem") continue;
    let entry = perCard.get(op.cardId);
    if (!entry) {
      entry = { base: new Map(), now: new Map(), added: 0 };
      perCard.set(op.cardId, entry);
    }
    if (op.kind === "toggle") {
      if (!entry.base.has(op.itemId)) entry.base.set(op.itemId, baseItemDone(state.checklist, op.cardId, op.itemId) ?? op.prev);
      entry.now.set(op.itemId, op.done);
    } else {
      entry.added += 1;
    }
  }
  const deltas = new Map<number, { done: number; total: number }>();
  for (const [cardId, entry] of perCard) {
    let done = 0;
    for (const [itemId, now] of entry.now) done += Number(now) - Number(entry.base.get(itemId) ?? now);
    deltas.set(cardId, { done, total: entry.added });
  }
  return deltas;
}

const realCount = (cards: ShownCard[]) => cards.filter(c => c.id !== null).length;

function locate(lists: Partial<Record<Column, ShownCard[]>>, id: number): { column: Column; index: number } | null {
  for (const column of COLUMNS) {
    const index = lists[column]?.findIndex(c => c.id === id) ?? -1;
    if (index >= 0) return { column, index };
  }
  return null;
}

/** The board as shown: the server's columns with the pending writes applied in the order they were made. */
export function shownColumns(state: BoardState): ShownColumn[] {
  const lists: Partial<Record<Column, ShownCard[]>> = {};
  for (const column of COLUMNS) {
    const data = state.columns[column];
    if (data.status === "ready") lists[column] = data.cards.map(c => ({ key: `card-${c.id}`, ...c }));
  }
  for (const op of state.ops) {
    switch (op.kind) {
      case "move": {
        const from = locate(lists, op.cardId);
        const target = lists[op.column];
        if (!from || !target) break;
        const source = lists[from.column];
        if (!source) break;
        const [card] = source.splice(from.index, 1);
        target.splice(Math.max(0, Math.min(op.index, realCount(target))), 0, card);
        break;
      }
      case "archive": {
        const from = locate(lists, op.cardId);
        if (from) lists[from.column]?.splice(from.index, 1);
        break;
      }
      case "rename": {
        const from = locate(lists, op.cardId);
        const list = from && lists[from.column];
        if (from && list) list[from.index] = { ...list[from.index], title: op.title };
        break;
      }
      case "addCard":
        lists[op.column]?.push({ key: `new-${op.opId}`, id: null, title: op.title, done: 0, total: 0 });
        break;
      default:
        break;
    }
  }
  const deltas = checklistDeltas(state);
  return COLUMNS.map(column => {
    const data = state.columns[column];
    const cards = (lists[column] ?? []).map(card => {
      const delta = card.id === null ? undefined : deltas.get(card.id);
      return delta ? { ...card, done: card.done + delta.done, total: card.total + delta.total } : card;
    });
    return { column, status: data.status, error: data.error, cards };
  });
}

export function findShown(columns: ShownColumn[], id: number): { card: ShownCard; column: Column; index: number } | null {
  for (const col of columns) {
    const index = col.cards.findIndex(c => c.id === id);
    if (index >= 0) return { card: col.cards[index], column: col.column, index };
  }
  return null;
}

export type MoveOption = { direction: Direction; disabled: boolean };

/** The move buttons a shown card gets: none where it has nowhere to go, disabled where it may not go now. */
export function moveOptions(columns: ShownColumn[], column: Column, index: number): MoveOption[] {
  const colIndex = COLUMNS.indexOf(column);
  const cards = columns[colIndex].cards;
  const doingFull = columns[1].status !== "ready" || columns[1].cards.length >= WIP_LIMIT;
  const sideways = (target: number): MoveOption["disabled"] => {
    const col = columns[target];
    if (col.status !== "ready") return true;
    return col.column === "doing" && column !== "doing" && doingFull;
  };
  const options: MoveOption[] = [];
  if (colIndex > 0) options.push({ direction: "left", disabled: sideways(colIndex - 1) });
  if (colIndex < COLUMNS.length - 1) options.push({ direction: "right", disabled: sideways(colIndex + 1) });
  if (index > 0) options.push({ direction: "up", disabled: false });
  if (index < realCount(cards) - 1) options.push({ direction: "down", disabled: false });
  return options;
}

/** Where a move button takes a card, or null if it cannot go there now. */
export function planMove(state: BoardState, cardId: number, direction: Direction): { column: Column; index: number } | null {
  const columns = shownColumns(state);
  const at = findShown(columns, cardId);
  if (!at) return null;
  const option = moveOptions(columns, at.column, at.index).find(o => o.direction === direction);
  if (!option || option.disabled) return null;
  const colIndex = COLUMNS.indexOf(at.column);
  switch (direction) {
    case "left":
    case "right": {
      const target = columns[colIndex + (direction === "left" ? -1 : 1)];
      return { column: target.column, index: realCount(target.cards) };
    }
    case "up":
      return { column: at.column, index: at.index - 1 };
    case "down":
      return { column: at.column, index: at.index + 1 };
  }
}

/** The selected card's checklist as shown, with its pending writes applied; null while it isn't loaded. */
export function shownChecklist(state: BoardState): ShownItem[] | null {
  const { checklist, selectedId } = state;
  if (!checklist || checklist.cardId !== selectedId) return null;
  const items: ShownItem[] = checklist.items.map(i => ({ key: `item-${i.id}`, id: i.id, text: i.text, done: i.done }));
  for (const op of state.ops) {
    if (op.kind === "toggle" && op.cardId === selectedId) {
      const index = items.findIndex(i => i.id === op.itemId);
      if (index >= 0) items[index] = { ...items[index], done: op.done };
    } else if (op.kind === "addItem" && op.cardId === selectedId) {
      items.push({ key: `new-${op.opId}`, id: null, text: op.text, done: false });
    }
  }
  return items;
}

function mapCard(columns: Columns, cardId: number, fn: (card: Card) => Card): Columns {
  let next = columns;
  for (const column of COLUMNS) {
    const data = next[column];
    if (data.cards.some(c => c.id === cardId)) {
      next = setColumn(next, column, { ...data, cards: data.cards.map(c => (c.id === cardId ? fn(c) : c)) });
    }
  }
  return next;
}

function removeCard(columns: Columns, cardId: number): { columns: Columns; card: Card | null } {
  let card: Card | null = null;
  let next = columns;
  for (const column of COLUMNS) {
    const data = next[column];
    const found = data.cards.find(c => c.id === cardId);
    if (found) {
      card = found;
      next = setColumn(next, column, { ...data, cards: data.cards.filter(c => c.id !== cardId) });
    }
  }
  return { columns: next, card };
}

/** The selected card's checklist counts, which the board's card follows once the checklist loads. */
export function syncCounts(columns: Columns, checklist: Checklist): Columns {
  const done = checklist.items.filter(i => i.done).length;
  return mapCard(columns, checklist.cardId, c => ({ ...c, done, total: checklist.items.length }));
}

/** The server accepted a write: fold it into what the server last said, and stop showing it as pending. */
export function applyAccepted(state: BoardState, opId: number, result: WriteResult): Pick<BoardState, "columns" | "ops" | "checklist"> {
  const op = state.ops.find(o => o.opId === opId);
  const ops = state.ops.filter(o => o.opId !== opId);
  let { columns, checklist } = state;
  if (!op) return { columns, ops, checklist };
  switch (op.kind) {
    case "move": {
      const column = isColumn(result.column) ? result.column : op.column;
      const index = typeof result.index === "number" ? result.index : op.index;
      const removed = removeCard(columns, op.cardId);
      columns = removed.columns;
      const target = columns[column];
      if (removed.card && target.status === "ready") {
        const cards = [...target.cards];
        cards.splice(Math.max(0, Math.min(index, cards.length)), 0, removed.card);
        columns = setColumn(columns, column, { ...target, cards });
      }
      break;
    }
    case "rename":
      columns = mapCard(columns, op.cardId, c => ({ ...c, title: result.title ?? op.title }));
      break;
    case "addCard": {
      const target = columns[op.column];
      const id = result.id;
      if (typeof id === "number" && target.status === "ready" && !target.cards.some(c => c.id === id)) {
        const card: Card = { id, title: result.title ?? op.title, done: 0, total: 0 };
        columns = setColumn(columns, op.column, { ...target, cards: [...target.cards, card] });
      }
      break;
    }
    case "archive":
      columns = removeCard(columns, op.cardId).columns;
      break;
    case "toggle": {
      const before = itemBase(state, op.cardId, op.itemId) ?? op.prev;
      const change = Number(op.done) - Number(before);
      columns = mapCard(columns, op.cardId, c => ({ ...c, done: c.done + change }));
      if (checklist && checklist.cardId === op.cardId) {
        checklist = { ...checklist, items: checklist.items.map(i => (i.id === op.itemId ? { ...i, done: op.done } : i)) };
      }
      break;
    }
    case "addItem": {
      const item = result.item ?? null;
      columns = mapCard(columns, op.cardId, c => ({ ...c, done: c.done + Number(item?.done ?? false), total: c.total + 1 }));
      if (item && checklist && checklist.cardId === op.cardId && !checklist.items.some(i => i.id === item.id)) {
        checklist = { ...checklist, items: [...checklist.items, item] };
      }
      break;
    }
  }
  return { columns, ops, checklist };
}
