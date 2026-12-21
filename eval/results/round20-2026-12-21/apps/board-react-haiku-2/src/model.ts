// Pure board state. The screen is the last server snapshot with the user's own writes still in the air applied on
// top of it. A declined write is undone by dropping it. An accepted write is dropped once every column (or the
// card's checklist) has been read again after the server accepted it, so the snapshot has caught up.

export type Column = "todo" | "doing" | "done";
export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

export type Card = { id: number; title: string; done: number; total: number };
export type Item = { id: number; text: string; done: boolean };
export type ErrorField = "moveError" | "addError" | "renameError" | "itemError" | "archiveError";

/** A write the user made. `at` is set once the server has accepted it; `serverId` is the id the server answered with. */
export type Op = { key: number; at: number | null; serverId: number | null } & (
  | { kind: "move"; id: number; to: Column; index: number }
  | { kind: "rename"; id: number; title: string }
  | { kind: "archive"; id: number }
  | { kind: "add"; title: string }
  | { kind: "toggle"; cardId: number; itemId: number; done: boolean }
  | { kind: "addItem"; cardId: number; text: string }
);

export type ColumnState = { loaded: boolean; error: string | null; cards: Card[]; seq: number; readAt: number };
type ChecklistState = { loaded: boolean; error: string | null; items: Item[]; seq: number; readAt: number };

export type BoardState = {
  cols: Record<Column, ColumnState>;
  ops: Op[];
  selected: number | null;
  checklists: Record<number, ChecklistState>;
  moveError: string | null;
  addError: string | null;
  renameError: string | null;
  itemError: string | null;
  archiveError: string | null;
};

export type Action =
  | { type: "columnStart"; column: Column; seq: number }
  | { type: "columnOk"; column: Column; seq: number; cards: Card[] }
  | { type: "columnFail"; column: Column; seq: number; message: string }
  | { type: "start"; op: Op; field: ErrorField }
  | { type: "accept"; key: number; at: number; serverId: number | null }
  | { type: "decline"; key: number; field: ErrorField; message: string }
  | { type: "select"; id: number | null }
  | { type: "checklistStart"; cardId: number; seq: number }
  | { type: "checklistOk"; cardId: number; seq: number; items: Item[] }
  | { type: "checklistFail"; cardId: number; seq: number; message: string };

export type CardView = { key: string; id: number | null; title: string; done: number; total: number };
export type ItemView = { key: string; id: number | null; text: string; done: boolean };
export type Columns = Record<Column, CardView[]>;

const emptyColumn = (): ColumnState => ({ loaded: false, error: null, cards: [], seq: 0, readAt: 0 });
const emptyChecklist = (): ChecklistState => ({ loaded: false, error: null, items: [], seq: 0, readAt: 0 });

export const initialBoard: BoardState = {
  cols: { todo: emptyColumn(), doing: emptyColumn(), done: emptyColumn() },
  ops: [],
  selected: null,
  checklists: {},
  moveError: null,
  addError: null,
  renameError: null,
  itemError: null,
  archiveError: null,
};

function withError(s: BoardState, field: ErrorField, message: string | null): BoardState {
  switch (field) {
    case "moveError": return { ...s, moveError: message };
    case "addError": return { ...s, addError: message };
    case "renameError": return { ...s, renameError: message };
    case "itemError": return { ...s, itemError: message };
    case "archiveError": return { ...s, archiveError: message };
  }
}

function step(s: BoardState, a: Action): BoardState {
  switch (a.type) {
    case "columnStart": {
      const c = s.cols[a.column];
      return { ...s, cols: { ...s.cols, [a.column]: { ...c, seq: a.seq, error: null } } };
    }
    case "columnOk": {
      const c = s.cols[a.column];
      if (a.seq < c.seq) return s;
      return { ...s, cols: { ...s.cols, [a.column]: { ...c, loaded: true, error: null, cards: a.cards, readAt: a.seq } } };
    }
    case "columnFail": {
      const c = s.cols[a.column];
      if (a.seq < c.seq) return s;
      return { ...s, cols: { ...s.cols, [a.column]: { ...c, error: a.message } } };
    }
    case "start":
      return withError({ ...s, ops: [...s.ops, a.op] }, a.field, null);
    case "accept":
      return { ...s, ops: s.ops.map(o => (o.key === a.key ? { ...o, at: a.at, serverId: a.serverId } : o)) };
    case "decline": {
      const op = s.ops.find(o => o.key === a.key);
      const next: BoardState = { ...s, ops: s.ops.filter(o => o.key !== a.key) };
      if (!op) return next;
      const owner = op.kind === "rename" ? op.id : op.kind === "toggle" || op.kind === "addItem" ? op.cardId : null;
      if ((a.field === "renameError" || a.field === "itemError") && owner !== s.selected) return next;
      return withError(next, a.field, a.message);
    }
    case "select": {
      const checklists = { ...s.checklists };
      if (a.id !== null) delete checklists[a.id];
      return { ...s, selected: a.id, checklists, renameError: null, itemError: null };
    }
    case "checklistStart": {
      const cur = s.checklists[a.cardId] ?? emptyChecklist();
      return { ...s, checklists: { ...s.checklists, [a.cardId]: { ...cur, seq: a.seq, error: null } } };
    }
    case "checklistOk": {
      const cur = s.checklists[a.cardId] ?? emptyChecklist();
      if (a.seq < cur.seq) return s;
      return { ...s, checklists: { ...s.checklists, [a.cardId]: { ...cur, loaded: true, error: null, items: a.items, readAt: a.seq } } };
    }
    case "checklistFail": {
      const cur = s.checklists[a.cardId] ?? emptyChecklist();
      if (a.seq < cur.seq) return s;
      return { ...s, checklists: { ...s.checklists, [a.cardId]: { ...cur, error: a.message } } };
    }
  }
}

/** Drops accepted writes that the latest reads have caught up with. */
function prune(s: BoardState): BoardState {
  const ops = s.ops.filter(op => {
    const at = op.at;
    if (at === null) return true;
    if (op.kind === "toggle" || op.kind === "addItem") {
      const list = s.checklists[op.cardId];
      return !(list?.loaded && list.readAt > at);
    }
    return !COLUMNS.every(c => s.cols[c].loaded && s.cols[c].readAt > at);
  });
  return ops.length === s.ops.length ? s : { ...s, ops };
}

export function boardReducer(s: BoardState, a: Action): BoardState {
  return prune(step(s, a));
}

/** The checklist of a card as shown: the loaded items with the card's own item writes applied, in order. */
export function itemsFor(s: BoardState, cardId: number): ItemView[] {
  const list = s.checklists[cardId];
  const items: ItemView[] = list?.loaded
    ? list.items.map(i => ({ key: `i${i.id}`, id: i.id, text: i.text, done: i.done }))
    : [];
  for (const op of s.ops) {
    if (op.kind === "toggle" && op.cardId === cardId) {
      const item = items.find(i => i.id === op.itemId);
      if (item) item.done = op.done;
    } else if (op.kind === "addItem" && op.cardId === cardId) {
      if (op.at === null) {
        items.push({ key: `n${op.key}`, id: null, text: op.text, done: false });
      } else if (op.serverId !== null && !items.some(i => i.id === op.serverId)) {
        items.push({ key: `i${op.serverId}`, id: op.serverId, text: op.text, done: false });
      }
    }
  }
  return items;
}

/** The three columns as shown: the loaded cards with the board writes applied, in order. */
export function boardView(s: BoardState): Columns {
  const cols: Columns = { todo: [], doing: [], done: [] };
  for (const c of COLUMNS) {
    cols[c] = s.cols[c].cards.map(card => ({ key: `c${card.id}`, id: card.id, title: card.title, done: card.done, total: card.total }));
  }
  const find = (id: number) => {
    for (const c of COLUMNS) {
      const index = cols[c].findIndex(v => v.id === id);
      if (index >= 0) return { column: c, index };
    }
    return null;
  };
  for (const op of s.ops) {
    if (op.kind === "move") {
      const from = find(op.id);
      if (!from) continue;
      const [card] = cols[from.column].splice(from.index, 1);
      const dest = cols[op.to];
      dest.splice(Math.min(Math.max(op.index, 0), dest.length), 0, card);
    } else if (op.kind === "rename") {
      const at = find(op.id);
      if (at) cols[at.column][at.index] = { ...cols[at.column][at.index], title: op.title };
    } else if (op.kind === "archive") {
      for (const c of COLUMNS) cols[c] = cols[c].filter(v => v.id !== op.id);
    } else if (op.kind === "add") {
      if (op.at === null) {
        cols.todo.push({ key: `n${op.key}`, id: null, title: op.title, done: 0, total: 0 });
      } else if (op.serverId !== null && !find(op.serverId)) {
        cols.todo.push({ key: `c${op.serverId}`, id: op.serverId, title: op.title, done: 0, total: 0 });
      }
    }
  }
  // While the selected card's checklist is loaded, its counts come from the checklist, writes included.
  const selected = s.selected;
  if (selected !== null && s.checklists[selected]?.loaded) {
    const items = itemsFor(s, selected);
    const done = items.filter(i => i.done).length;
    for (const c of COLUMNS) {
      cols[c] = cols[c].map(v => (v.id === selected ? { ...v, done, total: items.length } : v));
    }
  }
  return cols;
}

export function findCard(view: Columns, id: number): { column: Column; card: CardView } | undefined {
  for (const column of COLUMNS) {
    const card = view[column].find(c => c.id === id);
    if (card) return { column, card };
  }
  return undefined;
}
