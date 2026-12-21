import * as api from "./api.js";
import type { Card, Column, Item } from "./api.js";
import { Store, errorMessage, call } from "./store";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

export type ColState = { status: "loading" | "error" | "ready"; error: string | null; cards: Card[] };

type MoveOp = { kind: "move"; opId: number; id: number; column: Column; index: number };
type RenameOp = { kind: "rename"; opId: number; id: number; title: string };
type ArchiveOp = { kind: "archive"; opId: number; id: number };
type AddOp = { kind: "add"; opId: number; title: string };
export type BoardOp = MoveOp | RenameOp | ArchiveOp | AddOp;

type ToggleOp = { kind: "toggle"; opId: number; cardId: number; itemId: number; done: boolean };
type AddItemOp = { kind: "addItem"; opId: number; cardId: number; text: string };
export type ItemOp = ToggleOp | AddItemOp;

export type Checklist = { cardId: number; status: "loading" | "error" | "ready"; error: string | null };

export type BoardState = {
  /** what the server last told us, per column */
  cols: Record<Column, ColState>;
  /** board writes sent and not yet answered, oldest first (shown on top of `cols`) */
  ops: BoardOp[];
  /** checklist writes sent and not yet answered, oldest first */
  itemOps: ItemOp[];
  /** what the server last told us of the checklists we hold (the selected card, and cards with writes out) */
  lists: ReadonlyMap<number, Item[]>;
  selected: number | null;
  checklist: Checklist | null;
  moveError: string | null;
  addError: string | null;
  archiveError: string | null;
  renameError: string | null;
  itemError: string | null;
};

/** A card as shown: `id` is null while the server has not yet answered its add. */
export type CardView = { key: string; id: number | null; title: string; done: number; total: number };
export type ItemView = { key: string; id: number | null; text: string; done: boolean };
export type BoardView = Record<Column, CardView[]>;

const colKey = (c: Column) => `col:${c}`;
const listKey = (id: number) => `list:${id}`;
const COL_KEYS = COLUMNS.map(colKey);

const isColumn = (c: unknown): c is Column => c === "todo" || c === "doing" || c === "done";
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const countDone = (items: readonly { done: boolean }[]) => items.reduce((n, i) => n + (i.done ? 1 : 0), 0);

/** The checklist of `cardId` as shown: the server's items with the writes still out applied. */
export function itemsView(base: readonly Item[], ops: readonly ItemOp[], cardId: number): ItemView[] {
  let items: ItemView[] = base.map(i => ({ key: `i${i.id}`, id: i.id, text: i.text, done: i.done }));
  for (const op of ops) {
    if (op.cardId !== cardId) continue;
    if (op.kind === "toggle") items = items.map(i => (i.id === op.itemId ? { ...i, done: op.done } : i));
    else items = [...items, { key: `t${op.opId}`, id: null, text: op.text, done: false }];
  }
  return items;
}

/** The board as shown: the server's columns with the writes still out applied, in the order they were made. */
export function boardView(s: BoardState): BoardView {
  const view: BoardView = {
    todo: s.cols.todo.cards.map(toView),
    doing: s.cols.doing.cards.map(toView),
    done: s.cols.done.cards.map(toView),
  };
  for (const op of s.ops) {
    if (op.kind === "move") {
      const found = take(view, op.id);
      if (found) view[op.column].splice(clamp(op.index, 0, view[op.column].length), 0, found);
    } else if (op.kind === "rename") {
      for (const c of COLUMNS) view[c] = view[c].map(v => (v.id === op.id ? { ...v, title: op.title } : v));
    } else if (op.kind === "archive") {
      take(view, op.id);
    } else {
      view.todo.push({ key: `t${op.opId}`, id: null, title: op.title, done: 0, total: 0 });
    }
  }
  for (const [cardId, base] of s.lists) {
    if (!s.itemOps.some(o => o.cardId === cardId)) continue;
    const shown = itemsView(base, s.itemOps, cardId);
    const dDone = countDone(shown) - countDone(base);
    const dTotal = shown.length - base.length;
    for (const c of COLUMNS) view[c] = view[c].map(v => (v.id === cardId ? { ...v, done: v.done + dDone, total: v.total + dTotal } : v));
  }
  return view;
}

function toView(c: Card): CardView {
  return { key: `c${c.id}`, id: c.id, title: c.title, done: c.done, total: c.total };
}

function take(view: BoardView, id: number): CardView | null {
  for (const c of COLUMNS) {
    const i = view[c].findIndex(v => v.id === id);
    if (i >= 0) return view[c].splice(i, 1)[0];
  }
  return null;
}

export function locate(view: BoardView, id: number): { column: Column; index: number } | null {
  for (const column of COLUMNS) {
    const index = view[column].findIndex(v => v.id === id);
    if (index >= 0) return { column, index };
  }
  return null;
}

function mapCards(cols: Record<Column, ColState>, fn: (cards: Card[]) => Card[]): Record<Column, ColState> {
  return {
    todo: { ...cols.todo, cards: fn(cols.todo.cards) },
    doing: { ...cols.doing, cards: fn(cols.doing.cards) },
    done: { ...cols.done, cards: fn(cols.done.cards) },
  };
}

function initial(): BoardState {
  const loading = (): ColState => ({ status: "loading", error: null, cards: [] });
  return {
    cols: { todo: loading(), doing: loading(), done: loading() },
    ops: [],
    itemOps: [],
    lists: new Map(),
    selected: null,
    checklist: null,
    moveError: null,
    addError: null,
    archiveError: null,
    renameError: null,
    itemError: null,
  };
}

export type Direction = "left" | "right" | "up" | "down";

/** Where a move button would send a card, or null when it has nowhere to go. */
export function moveTarget(view: BoardView, column: Column, index: number, dir: Direction): { column: Column; index: number } | null {
  const ci = COLUMNS.indexOf(column);
  if (dir === "up") return index > 0 ? { column, index: index - 1 } : null;
  if (dir === "down") return index < view[column].length - 1 ? { column, index: index + 1 } : null;
  const target = COLUMNS[ci + (dir === "left" ? -1 : 1)];
  if (!target) return null;
  return { column: target, index: view[target].length };
}

/** Whether a move that has somewhere to go is allowed right now (target loaded, work-in-progress limit). */
export function moveAllowed(s: BoardState, view: BoardView, from: Column, to: Column): boolean {
  if (s.cols[from].status !== "ready" || s.cols[to].status !== "ready") return false;
  if (to === "doing" && from !== "doing" && view.doing.length >= WIP_LIMIT) return false;
  return true;
}

/**
 * The board page's state. Writes show at once as pending operations laid over what the server last said; an answer
 * folds an accepted write into that, or drops a declined one, without disturbing the other writes still out. Once the
 * writes have settled, the columns (and the open checklist) are asked again, since others work on the same board.
 */
export class BoardStore extends Store<BoardState> {
  private seq = 0;
  /** per resource: bumped whenever a write touching it is answered, so older reads of it are known to be stale */
  private epochs = new Map<string, number>();
  /** per resource: the newest read asked */
  private latest = new Map<string, number>();
  /** resources to ask again once their writes have settled */
  private dirty = new Set<string>();

  constructor() {
    super(initial());
  }

  protected onStart() {
    for (const c of COLUMNS) this.fetchColumn(c);
  }

  // reads

  private beginRead(key: string) {
    const req = ++this.seq;
    this.latest.set(key, req);
    const epoch = this.epochs.get(key) ?? 0;
    return () => this.alive && this.latest.get(key) === req && (this.epochs.get(key) ?? 0) === epoch;
  }

  private fetchColumn(c: Column) {
    const fresh = this.beginRead(colKey(c));
    call(() => api.fetchCards(c)).then(
      cards => {
        if (!fresh()) return;
        this.set(s => ({ cols: { ...s.cols, [c]: { status: "ready", error: null, cards: Array.isArray(cards) ? cards : [] } } }));
      },
      e => {
        if (!fresh()) return;
        // A background re-read that fails keeps what is shown; a first load shows the error.
        if (this.state.cols[c].status === "ready") return;
        this.set(s => ({ cols: { ...s.cols, [c]: { status: "error", error: errorMessage(e), cards: [] } } }));
      },
    );
  }

  private fetchList(cardId: number) {
    const fresh = this.beginRead(listKey(cardId));
    call(() => api.fetchChecklist(cardId)).then(
      items => {
        if (!fresh()) return;
        const s = this.state;
        if (s.selected !== cardId && !s.itemOps.some(o => o.cardId === cardId)) return;
        this.set({
          lists: new Map(s.lists).set(cardId, Array.isArray(items) ? items : []),
          checklist: s.checklist?.cardId === cardId ? { cardId, status: "ready", error: null } : s.checklist,
        });
      },
      e => {
        if (!fresh()) return;
        const cl = this.state.checklist;
        if (cl?.cardId !== cardId || cl.status === "ready") return;
        this.set({ checklist: { cardId, status: "error", error: errorMessage(e) } });
      },
    );
  }

  retry = (c: Column) => {
    if (this.state.cols[c].status !== "error") return;
    this.set(s => ({ cols: { ...s.cols, [c]: { status: "loading", error: null, cards: [] } } }));
    this.fetchColumn(c);
  };

  /** A write was answered: reads of what it touched that are still out are stale; ask again once writes settle. */
  private settled(keys: string[]) {
    for (const k of keys) {
      this.epochs.set(k, (this.epochs.get(k) ?? 0) + 1);
      this.dirty.add(k);
    }
    const s = this.state;
    if (!s.ops.length && !s.itemOps.length) {
      for (const c of COLUMNS) {
        if (this.dirty.delete(colKey(c))) this.fetchColumn(c);
      }
    }
    for (const k of [...this.dirty]) {
      if (!k.startsWith("list:")) continue;
      const cardId = Number(k.slice(5));
      if (s.itemOps.some(o => o.cardId === cardId)) continue;
      this.dirty.delete(k);
      if (s.checklist?.cardId === cardId) this.fetchList(cardId);
      else if (s.lists.has(cardId) && s.selected !== cardId) {
        const lists = new Map(s.lists);
        lists.delete(cardId);
        this.set({ lists });
      }
    }
  }

  // board writes

  private boardWrite<T>(
    op: BoardOp,
    send: () => Promise<T>,
    accepted: (s: BoardState, r: T) => Partial<BoardState>,
    declined: (s: BoardState, message: string) => Partial<BoardState>,
  ) {
    this.set(s => ({ ops: [...s.ops, op] }));
    call(send).then(
      r => {
        if (!this.alive) return;
        this.set(s => ({ ...accepted(s, r), ops: s.ops.filter(o => o !== op) }));
        this.settled(COL_KEYS);
      },
      e => {
        if (!this.alive) return;
        this.set(s => ({ ...declined(s, errorMessage(e)), ops: s.ops.filter(o => o !== op) }));
        this.settled(COL_KEYS);
      },
    );
  }

  move = (id: number, dir: Direction) => {
    const s = this.state;
    const view = boardView(s);
    const at = locate(view, id);
    if (!at) return;
    const to = moveTarget(view, at.column, at.index, dir);
    if (!to || !moveAllowed(s, view, at.column, to.column)) return;
    this.set({ moveError: null });
    this.boardWrite(
      { kind: "move", opId: ++this.seq, id, column: to.column, index: to.index },
      () => api.moveCard(id, to.column, to.index),
      (st, r) => {
        const column = r && isColumn(r.column) ? r.column : to.column;
        const index = r && typeof r.index === "number" ? r.index : to.index;
        let card: Card | undefined;
        for (const c of COLUMNS) card ??= st.cols[c].cards.find(x => x.id === id);
        if (!card) return {};
        const moved = card;
        const cols = mapCards(st.cols, cards => cards.filter(x => x.id !== id));
        const target = [...cols[column].cards];
        target.splice(clamp(index, 0, target.length), 0, moved);
        return { cols: { ...cols, [column]: { ...cols[column], cards: target } } };
      },
      (_, message) => ({ moveError: message }),
    );
  };

  add = (title: string) => {
    this.set({ addError: null });
    this.boardWrite(
      { kind: "add", opId: ++this.seq, title },
      () => api.addCard("todo", title),
      (st, r) => {
        if (st.cols.todo.cards.some(c => c.id === r.id)) return {};
        const card: Card = { id: r.id, title: r.title ?? title, done: 0, total: 0 };
        return { cols: { ...st.cols, todo: { ...st.cols.todo, cards: [...st.cols.todo.cards, card] } } };
      },
      (_, message) => ({ addError: message }),
    );
  };

  rename = (id: number, title: string) => {
    this.set({ renameError: null });
    this.boardWrite(
      { kind: "rename", opId: ++this.seq, id, title },
      () => api.renameCard(id, title),
      (st, r) => {
        const t = r && typeof r.title === "string" ? r.title : title;
        return { cols: mapCards(st.cols, cards => cards.map(c => (c.id === id ? { ...c, title: t } : c))) };
      },
      (st, message) => (st.selected === id ? { renameError: message } : {}),
    );
  };

  archive = (id: number) => {
    const s = this.state;
    this.set({
      archiveError: null,
      ...(s.selected === id ? { selected: null, checklist: null, renameError: null, itemError: null } : {}),
    });
    this.boardWrite(
      { kind: "archive", opId: ++this.seq, id },
      () => api.archiveCard(id),
      st => ({ cols: mapCards(st.cols, cards => cards.filter(c => c.id !== id)) }),
      (_, message) => ({ archiveError: message }),
    );
  };

  // selection and checklist

  select = (id: number) => {
    const s = this.state;
    if (s.selected === id) return;
    const lists = new Map(s.lists);
    for (const k of lists.keys()) if (!s.itemOps.some(o => o.cardId === k)) lists.delete(k);
    this.set({
      selected: id,
      checklist: { cardId: id, status: "loading", error: null },
      renameError: null,
      itemError: null,
      lists,
    });
    this.fetchList(id);
  };

  private itemWrite<T>(op: ItemOp, send: () => Promise<T>, fold: (base: Item[], r: T) => Item[]) {
    const cardId = op.cardId;
    this.set(s => ({ itemOps: [...s.itemOps, op], itemError: null }));
    const keys = [...COL_KEYS, listKey(cardId)];
    call(send).then(
      r => {
        if (!this.alive) return;
        this.set(s => {
          const itemOps = s.itemOps.filter(o => o !== op);
          const base = s.lists.get(cardId);
          if (!base) return { itemOps };
          const next = fold(base, r);
          const dDone = countDone(next) - countDone(base);
          const dTotal = next.length - base.length;
          return {
            itemOps,
            lists: new Map(s.lists).set(cardId, next),
            cols: mapCards(s.cols, cards => cards.map(c => (c.id === cardId ? { ...c, done: c.done + dDone, total: c.total + dTotal } : c))),
          };
        });
        this.settled(keys);
      },
      e => {
        if (!this.alive) return;
        this.set(s => ({
          itemOps: s.itemOps.filter(o => o !== op),
          ...(s.selected === cardId ? { itemError: errorMessage(e) } : {}),
        }));
        this.settled(keys);
      },
    );
  }

  toggle = (cardId: number, itemId: number) => {
    const s = this.state;
    const base = s.lists.get(cardId);
    if (!base) return;
    const item = itemsView(base, s.itemOps, cardId).find(i => i.id === itemId);
    if (!item) return;
    const done = !item.done;
    this.itemWrite(
      { kind: "toggle", opId: ++this.seq, cardId, itemId, done },
      () => api.toggleItem(cardId, itemId, done),
      (items, r) => {
        const d = r && typeof r.done === "boolean" ? r.done : done;
        return items.map(i => (i.id === itemId ? { ...i, done: d } : i));
      },
    );
  };

  addItem = (cardId: number, text: string) => {
    if (!this.state.lists.has(cardId)) return;
    this.itemWrite(
      { kind: "addItem", opId: ++this.seq, cardId, text },
      () => api.addItem(cardId, text),
      (items, r) =>
        items.some(i => i.id === r.id) ? items : [...items, { id: r.id, text: r.text ?? text, done: Boolean(r.done) }],
    );
  };
}
