// Pure data helpers for the board: the server's last word (the "base") plus the writes still in the air
// (the "ops"), applied in the order they were made, give what the page shows. A write that lands is folded
// into the base; a write that is declined is dropped, which undoes exactly that write and nothing else.
import type { Card, Column, Item } from "./api";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

export type Op =
  | { opId: number; kind: "move"; id: number; column: Column; index: number }
  | { opId: number; kind: "rename"; id: number; title: string }
  | { opId: number; kind: "add"; title: string }
  | { opId: number; kind: "archive"; id: number }
  | { opId: number; kind: "toggle"; cardId: number; itemId: number; done: boolean }
  | { opId: number; kind: "addItem"; cardId: number; text: string };

export type OpResult =
  | { kind: "move"; column: string; index: number }
  | { kind: "rename"; title: string }
  | { kind: "add"; id: number; title: string }
  | { kind: "archive" }
  | { kind: "toggle"; done: boolean }
  | { kind: "addItem"; item: Item };

export type Cards = Record<Column, Card[]>;
export type Lists = Record<number, Item[]>;

export type ViewCard = {
  key: string;
  id: number | null; // null while an add is in the air
  title: string;
  done: number;
  total: number;
};
export type BoardView = Record<Column, ViewCard[]>;

export type ViewItem = { key: string; id: number | null; text: string; done: boolean };

export const isColumn = (c: string): c is Column => c === "todo" || c === "doing" || c === "done";

function removeCard<T extends { id: number | null }>(cols: Record<Column, T[]>, id: number): T | null {
  for (const c of COLUMNS) {
    const i = cols[c].findIndex(x => x.id === id);
    if (i >= 0) return cols[c].splice(i, 1)[0];
  }
  return null;
}

function insertAt<T>(list: T[], index: number, value: T) {
  list.splice(Math.max(0, Math.min(index, list.length)), 0, value);
}

/** the done value an item has on the server, as far as we know */
function baseDone(lists: Lists, cardId: number, itemId: number): boolean | undefined {
  return lists[cardId]?.find(i => i.id === itemId)?.done;
}

export function boardView(cards: Cards, ops: Op[], lists: Lists): BoardView {
  const view: BoardView = {
    todo: cards.todo.map(toView),
    doing: cards.doing.map(toView),
    done: cards.done.map(toView),
  };
  const lastToggle = new Map<string, Extract<Op, { kind: "toggle" }>>();
  const addedItems = new Map<number, number>();
  for (const op of ops) {
    switch (op.kind) {
      case "move": {
        const card = removeCard(view, op.id);
        if (card) insertAt(view[op.column], op.index, card);
        break;
      }
      case "rename":
        for (const c of COLUMNS) for (const card of view[c]) if (card.id === op.id) card.title = op.title;
        break;
      case "add":
        view.todo.push({ key: `new-${op.opId}`, id: null, title: op.title, done: 0, total: 0 });
        break;
      case "archive":
        removeCard(view, op.id);
        break;
      case "toggle":
        lastToggle.set(`${op.cardId}:${op.itemId}`, op);
        break;
      case "addItem":
        addedItems.set(op.cardId, (addedItems.get(op.cardId) ?? 0) + 1);
        break;
    }
  }
  const doneDelta = new Map<number, number>();
  for (const op of lastToggle.values()) {
    const base = baseDone(lists, op.cardId, op.itemId);
    if (base === undefined) continue;
    doneDelta.set(op.cardId, (doneDelta.get(op.cardId) ?? 0) + Number(op.done) - Number(base));
  }
  for (const c of COLUMNS)
    for (const card of view[c]) {
      if (card.id === null) continue;
      card.done += doneDelta.get(card.id) ?? 0;
      card.total += addedItems.get(card.id) ?? 0;
    }
  return view;
}

function toView(card: Card): ViewCard {
  return { key: `card-${card.id}`, id: card.id, title: card.title, done: card.done, total: card.total };
}

export function findCard(view: BoardView, id: number): { column: Column; index: number; card: ViewCard } | null {
  for (const column of COLUMNS) {
    const index = view[column].findIndex(c => c.id === id);
    if (index >= 0) return { column, index, card: view[column][index] };
  }
  return null;
}

export function checklistView(base: Item[], ops: Op[], cardId: number): ViewItem[] {
  const items: ViewItem[] = base.map(i => ({ key: `item-${i.id}`, id: i.id, text: i.text, done: i.done }));
  for (const op of ops) {
    if (op.kind === "toggle" && op.cardId === cardId) {
      const item = items.find(i => i.id === op.itemId);
      if (item) item.done = op.done;
    } else if (op.kind === "addItem" && op.cardId === cardId) {
      items.push({ key: `new-item-${op.opId}`, id: null, text: op.text, done: false });
    }
  }
  return items;
}

/** fold an accepted write into the server state we hold */
export function commit(cards: Cards, lists: Lists, op: Op, result: OpResult): { cards: Cards; lists: Lists } {
  const next: Cards = { todo: [...cards.todo], doing: [...cards.doing], done: [...cards.done] };
  let nextLists = lists;
  const updateCard = (id: number, f: (c: Card) => Card) => {
    for (const c of COLUMNS) next[c] = next[c].map(card => (card.id === id ? f(card) : card));
  };
  if (op.kind === "move" && result.kind === "move") {
    const column = isColumn(result.column) ? result.column : op.column;
    const index = Number.isInteger(result.index) ? result.index : op.index;
    const card = removeCard(next, op.id);
    if (card) insertAt(next[column], index, card);
  } else if (op.kind === "rename" && result.kind === "rename") {
    updateCard(op.id, c => ({ ...c, title: result.title }));
  } else if (op.kind === "add" && result.kind === "add") {
    if (!findIn(next, result.id)) next.todo.push({ id: result.id, title: result.title, done: 0, total: 0 });
  } else if (op.kind === "archive") {
    removeCard(next, op.id);
  } else if (op.kind === "toggle" && result.kind === "toggle") {
    const base = baseDone(lists, op.cardId, op.itemId);
    if (base !== undefined && base !== result.done) {
      updateCard(op.cardId, c => ({ ...c, done: c.done + (result.done ? 1 : -1) }));
      nextLists = {
        ...lists,
        [op.cardId]: lists[op.cardId].map(i => (i.id === op.itemId ? { ...i, done: result.done } : i)),
      };
    }
  } else if (op.kind === "addItem" && result.kind === "addItem") {
    const list = lists[op.cardId];
    if (!list?.some(i => i.id === result.item.id)) {
      updateCard(op.cardId, c => ({ ...c, total: c.total + 1, done: c.done + (result.item.done ? 1 : 0) }));
      if (list) nextLists = { ...lists, [op.cardId]: [...list, result.item] };
    }
  }
  return { cards: next, lists: nextLists };
}

function findIn(cards: Cards, id: number): boolean {
  return COLUMNS.some(c => cards[c].some(card => card.id === id));
}

/** a freshly fetched checklist, keeping our known server value for items with toggles still in the air */
export function mergeFetchedList(prev: Item[] | undefined, fetched: Item[], ops: Op[], cardId: number): Item[] {
  return fetched.map(item => {
    const pending = ops.some(o => o.kind === "toggle" && o.cardId === cardId && o.itemId === item.id);
    const known = prev?.find(i => i.id === item.id);
    return pending && known ? { ...item, done: known.done } : item;
  });
}

export type MovePlan = { id: number; column: Column; index: number };
export type Direction = "left" | "right" | "up" | "down";

/** where a move button would put the card, as shown; null when it has nowhere to go or is not allowed */
export function planMove(view: BoardView, ready: Record<Column, boolean>, id: number, dir: Direction): MovePlan | null {
  const at = findCard(view, id);
  if (!at || !ready[at.column]) return null;
  const ci = COLUMNS.indexOf(at.column);
  if (dir === "up" || dir === "down") {
    const index = at.index + (dir === "up" ? -1 : 1);
    if (index < 0 || index >= view[at.column].length) return null;
    return { id, column: at.column, index };
  }
  const target = COLUMNS[ci + (dir === "left" ? -1 : 1)];
  if (!target || !ready[target]) return null;
  if (target === "doing" && view.doing.length >= WIP_LIMIT) return null;
  return { id, column: target, index: view[target].length };
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
