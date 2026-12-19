import type { Card, Column, Item } from "./api";

export const COLUMNS: Column[] = ["todo", "doing", "done"];
export const COLUMN_NAME: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

let seq = 0;
/** a fresh number for requests and optimistic operations */
export const nextSeq = () => ++seq;

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** a value loaded from the server; `req` is the request whose answer it is waiting for (stale answers are ignored) */
export type Loaded<T> = { status: "loading" | "error" | "ok"; data: T; error: string; req: number };
export const loading = <T>(data: T): Loaded<T> => ({ status: "loading", data, error: "", req: 0 });

/** writes sent to the server and not yet answered; shown on top of what the server last said */
export type Op =
  | { k: "move"; opId: number; id: number; to: Column; index: number }
  | { k: "rename"; opId: number; id: number; title: string }
  | { k: "archive"; opId: number; id: number }
  | { k: "add"; opId: number; title: string }
  | { k: "toggle"; opId: number; cardId: number; itemId: number; done: boolean }
  | { k: "addItem"; opId: number; cardId: number; text: string };

export type CardError = { id: number; msg: string } | null;

export type State = {
  cols: Record<Column, Loaded<Card[]>>;
  lists: Record<number, Loaded<Item[]>>;
  ops: Op[];
  selected: number | null;
  moveError: string | null;
  addError: string | null;
  archiveError: string | null;
  renameError: CardError;
  itemError: CardError;
};

export const initialState = (): State => ({
  cols: { todo: loading([]), doing: loading([]), done: loading([]) },
  lists: {},
  ops: [],
  selected: null,
  moveError: null,
  addError: null,
  archiveError: null,
  renameError: null,
  itemError: null,
});

export type Action =
  | { t: "colFetch"; col: Column; req: number; fresh: boolean }
  | { t: "colOk"; col: Column; req: number; cards: Card[] }
  | { t: "colFail"; col: Column; req: number; error: string }
  | { t: "listFetch"; id: number; req: number; fresh: boolean }
  | { t: "listOk"; id: number; req: number; items: Item[] }
  | { t: "listFail"; id: number; req: number; error: string }
  | { t: "select"; id: number }
  | { t: "opStart"; op: Op }
  | { t: "opDone"; opId: number; newId?: number; item?: Item }
  | { t: "opFail"; opId: number; error: string };

function fetching<T>(s: Loaded<T> | undefined, empty: T, req: number, fresh: boolean): Loaded<T> {
  if (!s || fresh || s.status !== "ok") return { status: "loading", data: s && !fresh ? s.data : empty, error: "", req };
  return { ...s, req }; // a background refresh: keep showing what we have
}
function landed<T>(s: Loaded<T> | undefined, req: number, data: T): Loaded<T> | undefined {
  if (!s || s.req !== req) return undefined;
  return { status: "ok", data, error: "", req };
}
function failed<T>(s: Loaded<T> | undefined, req: number, error: string): Loaded<T> | undefined {
  if (!s || s.req !== req) return undefined;
  if (s.status === "ok") return s; // a background refresh failed: keep what we have
  return { ...s, status: "error", error };
}

function locate(cols: Record<Column, Card[]>, id: number): [Column, number] | null {
  for (const c of COLUMNS) {
    const i = cols[c].findIndex(x => x.id === id);
    if (i >= 0) return [c, i];
  }
  return null;
}

/** apply an operation to the cards (used both for the optimistic view and to commit an accepted write) */
function applyCardOp(cols: Record<Column, Card[]>, op: Op, newId?: number): Record<Column, Card[]> {
  switch (op.k) {
    case "move": {
      const at = locate(cols, op.id);
      if (!at) return cols;
      const card = cols[at[0]][at[1]];
      const next = { ...cols, [at[0]]: cols[at[0]].filter(x => x.id !== op.id) };
      const target = [...next[op.to]];
      target.splice(Math.min(op.index, target.length), 0, card);
      next[op.to] = target;
      return next;
    }
    case "rename": {
      const at = locate(cols, op.id);
      if (!at) return cols;
      return { ...cols, [at[0]]: cols[at[0]].map(x => (x.id === op.id ? { ...x, title: op.title } : x)) };
    }
    case "archive": {
      const at = locate(cols, op.id);
      if (!at) return cols;
      return { ...cols, [at[0]]: cols[at[0]].filter(x => x.id !== op.id) };
    }
    case "add": {
      if (newId === undefined || locate(cols, newId)) return cols;
      return { ...cols, todo: [...cols.todo, { id: newId, title: op.title, done: 0, total: 0 }] };
    }
    default:
      return cols;
  }
}

function adjustCard(cols: Record<Column, Card[]>, id: number, dDone: number, dTotal: number): Record<Column, Card[]> {
  if (!dDone && !dTotal) return cols;
  const at = locate(cols, id);
  if (!at) return cols;
  return {
    ...cols,
    [at[0]]: cols[at[0]].map(x => (x.id === id ? { ...x, done: Math.max(0, x.done + dDone), total: Math.max(0, x.total + dTotal) } : x)),
  };
}

const baseCards = (s: State): Record<Column, Card[]> => ({ todo: s.cols.todo.data, doing: s.cols.doing.data, done: s.cols.done.data });

function withCards(s: State, cards: Record<Column, Card[]>): State {
  const cols = { ...s.cols };
  for (const c of COLUMNS) if (cards[c] !== s.cols[c].data) cols[c] = { ...s.cols[c], data: cards[c] };
  return { ...s, cols };
}

function commit(s: State, op: Op, newId?: number, item?: Item): State {
  switch (op.k) {
    case "move":
    case "rename":
    case "archive":
    case "add":
      return withCards(s, applyCardOp(baseCards(s), op, newId));
    case "toggle": {
      const list = s.lists[op.cardId];
      const before = list?.data.find(x => x.id === op.itemId);
      let next = s;
      if (list && before) {
        next = { ...s, lists: { ...s.lists, [op.cardId]: { ...list, data: list.data.map(x => (x.id === op.itemId ? { ...x, done: op.done } : x)) } } };
        if (before.done !== op.done) next = withCards(next, adjustCard(baseCards(next), op.cardId, op.done ? 1 : -1, 0));
      }
      return next;
    }
    case "addItem": {
      const list = s.lists[op.cardId];
      let next = withCards(s, adjustCard(baseCards(s), op.cardId, item?.done ? 1 : 0, 1));
      if (list && item && !list.data.some(x => x.id === item.id)) {
        next = { ...next, lists: { ...next.lists, [op.cardId]: { ...list, data: [...list.data, item] } } };
      }
      return next;
    }
  }
}

export function reducer(s: State, a: Action): State {
  switch (a.t) {
    case "colFetch":
      return { ...s, cols: { ...s.cols, [a.col]: fetching(s.cols[a.col], [], a.req, a.fresh) } };
    case "colOk": {
      const n = landed(s.cols[a.col], a.req, a.cards);
      return n ? { ...s, cols: { ...s.cols, [a.col]: n } } : s;
    }
    case "colFail": {
      const n = failed(s.cols[a.col], a.req, a.error);
      return n && n !== s.cols[a.col] ? { ...s, cols: { ...s.cols, [a.col]: n } } : s;
    }
    case "listFetch":
      return { ...s, lists: { ...s.lists, [a.id]: fetching(s.lists[a.id], [], a.req, a.fresh) } };
    case "listOk": {
      const n = landed(s.lists[a.id], a.req, a.items);
      return n ? { ...s, lists: { ...s.lists, [a.id]: n } } : s;
    }
    case "listFail": {
      const n = failed(s.lists[a.id], a.req, a.error);
      return n && n !== s.lists[a.id] ? { ...s, lists: { ...s.lists, [a.id]: n } } : s;
    }
    case "select":
      return { ...s, selected: a.id, renameError: null, itemError: null };
    case "opStart": {
      const op = a.op;
      const next: State = { ...s, ops: [...s.ops, op] };
      switch (op.k) {
        case "move": return { ...next, moveError: null };
        case "add": return { ...next, addError: null };
        case "rename": return { ...next, renameError: null };
        case "toggle":
        case "addItem": return { ...next, itemError: null };
        case "archive":
          return { ...next, archiveError: null, selected: s.selected === op.id ? null : s.selected, ...(s.selected === op.id ? { renameError: null, itemError: null } : {}) };
      }
      return next;
    }
    case "opDone": {
      const op = s.ops.find(o => o.opId === a.opId);
      if (!op) return s;
      return commit({ ...s, ops: s.ops.filter(o => o !== op) }, op, a.newId, a.item);
    }
    case "opFail": {
      const op = s.ops.find(o => o.opId === a.opId);
      if (!op) return s;
      const next: State = { ...s, ops: s.ops.filter(o => o !== op) };
      switch (op.k) {
        case "move": return { ...next, moveError: a.error };
        case "add": return { ...next, addError: a.error };
        case "archive": return { ...next, archiveError: a.error };
        case "rename": return { ...next, renameError: { id: op.id, msg: a.error } };
        case "toggle":
        case "addItem": return { ...next, itemError: { id: op.cardId, msg: a.error } };
      }
      return next;
    }
  }
}

export type Adding = { opId: number; title: string };
export type BoardView = { cols: Record<Column, Card[]>; adding: Adding[] };

/** the board as shown: what the server last said, with the writes still in the air on top */
export function viewBoard(s: State): BoardView {
  let cols = baseCards(s);
  const adding: Adding[] = [];
  const firstToggle = new Map<string, boolean>();
  const lastToggle = new Map<string, { cardId: number; done: boolean }>();
  const addedItems = new Map<number, number>();
  for (const op of s.ops) {
    if (op.k === "add") adding.push({ opId: op.opId, title: op.title });
    else if (op.k === "toggle") {
      const key = `${op.cardId}:${op.itemId}`;
      if (!firstToggle.has(key)) firstToggle.set(key, op.done);
      lastToggle.set(key, { cardId: op.cardId, done: op.done });
    } else if (op.k === "addItem") addedItems.set(op.cardId, (addedItems.get(op.cardId) ?? 0) + 1);
    else cols = applyCardOp(cols, op);
  }
  // each toggled item: it was !first before the first toggle, and is last now
  for (const [key, last] of lastToggle) {
    const was = !firstToggle.get(key);
    if (was !== last.done) cols = adjustCard(cols, last.cardId, last.done ? 1 : -1, 0);
  }
  for (const [id, n] of addedItems) cols = adjustCard(cols, id, 0, n);
  return { cols, adding };
}

export type ItemView = Item & { adding: boolean; key: string };

export function viewChecklist(s: State, cardId: number): ItemView[] {
  const list = s.lists[cardId];
  if (!list) return [];
  const items: ItemView[] = list.data.map(x => ({ ...x, adding: false, key: `i${x.id}` }));
  for (const op of s.ops) {
    if (op.k === "toggle" && op.cardId === cardId) {
      const i = items.findIndex(x => !x.adding && x.id === op.itemId);
      if (i >= 0) items[i] = { ...items[i], done: op.done };
    } else if (op.k === "addItem" && op.cardId === cardId) {
      items.push({ id: -op.opId, text: op.text, done: false, adding: true, key: `a${op.opId}` });
    }
  }
  return items;
}
