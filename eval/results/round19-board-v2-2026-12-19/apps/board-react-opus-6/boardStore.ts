import * as api from "./api.js";
import type { Card, Column, Item } from "./api";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

type Status = "loading" | "error" | "ready";

type ColBase = { status: Status; cards: Card[]; error: string };
type ListBase = { status: Status; items: Item[]; error: string };
type CardError = { cardId: number; message: string } | null;

/** A write that has been sent to the server and not answered yet; it is replayed over the server's data. */
type Op =
  | { kind: "move"; seq: number; id: number; column: Column; index: number }
  | { kind: "rename"; seq: number; id: number; title: string }
  | { kind: "archive"; seq: number; id: number }
  | { kind: "add"; seq: number; title: string }
  | { kind: "toggle"; seq: number; cardId: number; itemId: number; done: boolean; delta: number }
  | { kind: "addItem"; seq: number; cardId: number; text: string };

type State = {
  cols: Record<Column, ColBase>;
  lists: ReadonlyMap<number, ListBase>;
  ops: readonly Op[];
  selected: number | null;
  moveError: string;
  addError: string;
  archiveError: string;
  renameError: CardError;
  itemError: CardError;
};

export type ShownCard = { key: string; id: number | null; title: string; done: number; total: number };
export type ShownItem = { key: string; id: number | null; text: string; done: boolean };
export type ShownColumn = { status: Status; error: string; cards: ShownCard[] };
export type ShownDetail = {
  id: number;
  title: string;
  column: Column;
  list: { status: Status; error: string; items: ShownItem[] };
  renameError: string;
  itemError: string;
};
export type BoardView = {
  cols: Record<Column, ShownColumn>;
  detail: ShownDetail | null;
  moveError: string;
  addError: string;
  archiveError: string;
};

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const isColumn = (c: unknown): c is Column => typeof c === "string" && (COLUMNS as readonly string[]).includes(c);
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

function locate(cols: Record<Column, { cards: { id: number | null }[] }>, id: number): { column: Column; index: number } | null {
  for (const column of COLUMNS) {
    const index = cols[column].cards.findIndex(c => c.id === id);
    if (index >= 0) return { column, index };
  }
  return null;
}

/** The screen: the server's data with every unanswered write replayed over it, oldest first. */
function derive(s: State): BoardView {
  const cols = {} as Record<Column, ShownColumn>;
  for (const c of COLUMNS) {
    const b = s.cols[c];
    cols[c] = {
      status: b.status,
      error: b.error,
      cards: b.status === "ready" ? b.cards.map(k => ({ key: `c${k.id}`, ...k })) : [],
    };
  }
  const lists = new Map<number, ShownItem[] | null>();
  const listOf = (cardId: number) => {
    if (!lists.has(cardId)) {
      const b = s.lists.get(cardId);
      lists.set(cardId, b && b.status === "ready" ? b.items.map(i => ({ key: `i${i.id}`, ...i })) : null);
    }
    return lists.get(cardId) ?? null;
  };
  const card = (id: number) => {
    const at = locate(cols, id);
    return at ? cols[at.column].cards[at.index] : null;
  };

  for (const op of s.ops) {
    switch (op.kind) {
      case "move": {
        const at = locate(cols, op.id);
        if (!at || cols[op.column].status !== "ready") break;
        const [moved] = cols[at.column].cards.splice(at.index, 1);
        const target = cols[op.column].cards;
        target.splice(clamp(op.index, 0, target.length), 0, moved);
        break;
      }
      case "rename": {
        const k = card(op.id);
        if (k) k.title = op.title;
        break;
      }
      case "archive": {
        const at = locate(cols, op.id);
        if (at) cols[at.column].cards.splice(at.index, 1);
        break;
      }
      case "add":
        if (cols.todo.status === "ready") cols.todo.cards.push({ key: `t${op.seq}`, id: null, title: op.title, done: 0, total: 0 });
        break;
      case "toggle": {
        let delta = op.delta;
        const items = listOf(op.cardId);
        if (items) {
          const i = items.findIndex(x => x.id === op.itemId);
          if (i >= 0) {
            delta = Number(op.done) - Number(items[i].done);
            items[i] = { ...items[i], done: op.done };
          } else delta = 0;
        }
        const k = card(op.cardId);
        if (k) k.done = clamp(k.done + delta, 0, k.total);
        break;
      }
      case "addItem": {
        const items = listOf(op.cardId);
        if (items) items.push({ key: `t${op.seq}`, id: null, text: op.text, done: false });
        const k = card(op.cardId);
        if (k) k.total += 1;
        break;
      }
    }
  }

  let detail: ShownDetail | null = null;
  if (s.selected !== null) {
    const at = locate(cols, s.selected);
    if (at) {
      const k = cols[at.column].cards[at.index];
      const b = s.lists.get(s.selected) ?? { status: "loading" as const, items: [], error: "" };
      detail = {
        id: s.selected,
        title: k.title,
        column: at.column,
        list: { status: b.status, error: b.error, items: b.status === "ready" ? (listOf(s.selected) ?? []) : [] },
        renameError: s.renameError?.cardId === s.selected ? s.renameError.message : "",
        itemError: s.itemError?.cardId === s.selected ? s.itemError.message : "",
      };
    }
  }
  return { cols, detail, moveError: s.moveError, addError: s.addError, archiveError: s.archiveError };
}

const loadingCol = (): ColBase => ({ status: "loading", cards: [], error: "" });

/**
 * The board page's data. One store per visit to the page: leaving the page stops it, and answers that arrive
 * afterwards are dropped.
 *
 * Writes are shown at once and replayed over the server's data until answered. While any write is out, column
 * answers that would replace data on screen are held back (they may predate the write); once every write is
 * answered, the columns the writes touched are asked again, so changes made by other people show up.
 */
export class BoardStore {
  private state: State = {
    cols: { todo: loadingCol(), doing: loadingCol(), done: loadingCol() },
    lists: new Map(),
    ops: [],
    selected: null,
    moveError: "",
    addError: "",
    archiveError: "",
    renameError: null,
    itemError: null,
  };
  private view: BoardView = derive(this.state);
  private listeners = new Set<() => void>();
  private alive = false;
  private seq = 0;
  private colToken: Record<Column, number> = { todo: 0, doing: 0, done: 0 };
  private listToken = new Map<number, number>();
  private boardWrites = 0;
  private dirtyCols = new Set<Column>();
  private listWrites = new Map<number, number>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getSnapshot = () => this.view;

  private set(patch: Partial<State>) {
    this.state = { ...this.state, ...patch };
    this.view = derive(this.state);
    for (const l of this.listeners) l();
  }
  private setCol(c: Column, col: ColBase) {
    this.set({ cols: { ...this.state.cols, [c]: col } });
  }
  private setList(cardId: number, list: ListBase) {
    const lists = new Map(this.state.lists);
    lists.set(cardId, list);
    this.set({ lists });
  }

  start() {
    this.alive = true;
    for (const c of COLUMNS) this.fetchCol(c);
  }
  stop() {
    this.alive = false;
  }

  // ---- reads ----

  private fetchCol(c: Column) {
    const token = ++this.colToken[c];
    const current = () => this.alive && token === this.colToken[c];
    api.fetchCards(c).then(
      cards => {
        if (!current()) return;
        if (this.boardWrites > 0 && this.state.cols[c].status === "ready") {
          this.dirtyCols.add(c);
          return;
        }
        this.setCol(c, { status: "ready", cards, error: "" });
      },
      (e: unknown) => {
        if (!current()) return;
        if (this.state.cols[c].status === "ready") return; // a background refresh failed: keep what is shown
        this.setCol(c, { status: "error", cards: [], error: message(e) });
      },
    );
  }

  retry(c: Column) {
    if (this.state.cols[c].status === "ready") return;
    this.setCol(c, loadingCol());
    this.fetchCol(c);
  }

  private fetchList(cardId: number) {
    const token = (this.listToken.get(cardId) ?? 0) + 1;
    this.listToken.set(cardId, token);
    const current = () => this.alive && this.listToken.get(cardId) === token;
    api.fetchChecklist(cardId).then(
      items => {
        if (!current()) return;
        if ((this.listWrites.get(cardId) ?? 0) > 0 && this.state.lists.get(cardId)?.status === "ready") return;
        this.setList(cardId, { status: "ready", items, error: "" });
      },
      (e: unknown) => {
        if (!current()) return;
        if (this.state.lists.get(cardId)?.status === "ready") return;
        this.setList(cardId, { status: "error", items: [], error: message(e) });
      },
    );
  }

  select(id: number) {
    if (this.state.selected === id) return;
    const lists = new Map(this.state.lists);
    lists.set(id, { status: "loading", items: [], error: "" });
    this.set({ selected: id, lists, renameError: null, itemError: null });
    this.fetchList(id);
  }

  // ---- write bookkeeping ----

  private beginWrite(op: Op, touched: Column[], patch: Partial<State> = {}, listCard?: number) {
    this.boardWrites++;
    for (const c of touched) this.dirtyCols.add(c);
    if (listCard !== undefined) this.listWrites.set(listCard, (this.listWrites.get(listCard) ?? 0) + 1);
    this.set({ ...patch, ops: [...this.state.ops, op] });
  }

  /** Drops the op from the replay, applying `patch` (the server's answer folded into its data) in the same step. */
  private endWrite(op: Op, patch: Partial<State>, listCard?: number) {
    this.set({ ...patch, ops: this.state.ops.filter(o => o !== op) });
    if (listCard !== undefined) {
      const left = (this.listWrites.get(listCard) ?? 1) - 1;
      this.listWrites.set(listCard, left);
      if (left === 0 && this.state.selected === listCard) this.fetchList(listCard);
    }
    this.boardWrites--;
    if (this.boardWrites === 0) {
      const dirty = [...this.dirtyCols];
      this.dirtyCols.clear();
      for (const c of dirty) this.fetchCol(c);
    }
  }

  /** Base columns with `edit` applied to copies of the ready ones. */
  private editCols(edit: (cols: Record<Column, ColBase>) => void): Record<Column, ColBase> {
    const cols = {} as Record<Column, ColBase>;
    for (const c of COLUMNS) cols[c] = { ...this.state.cols[c], cards: [...this.state.cols[c].cards] };
    edit(cols);
    return cols;
  }
  private editBaseCard(id: number, edit: (card: Card) => Card) {
    return this.editCols(cols => {
      const at = locate(cols, id);
      if (at) cols[at.column].cards[at.index] = edit(cols[at.column].cards[at.index]);
    });
  }

  private columnOf(id: number): Column | null {
    for (const c of COLUMNS) if (this.view.cols[c].cards.some(k => k.id === id)) return c;
    return null;
  }

  // ---- writes ----

  /** Where a move button would take card `id`, or null when it has nowhere to go or is not allowed right now. */
  target(id: number, dir: "left" | "right" | "up" | "down"): { column: Column; index: number } | null {
    const cols = this.view.cols;
    const from = this.columnOf(id);
    if (!from) return null;
    const index = cols[from].cards.findIndex(k => k.id === id);
    if (dir === "up" || dir === "down") {
      const to = dir === "up" ? index - 1 : index + 1;
      return to >= 0 && to < cols[from].cards.length ? { column: from, index: to } : null;
    }
    const ci = COLUMNS.indexOf(from) + (dir === "left" ? -1 : 1);
    if (ci < 0 || ci >= COLUMNS.length) return null;
    const column = COLUMNS[ci];
    if (cols[column].status !== "ready") return null;
    if (column === "doing" && cols.doing.cards.length >= WIP_LIMIT) return null;
    return { column, index: cols[column].cards.length };
  }

  move(id: number, dir: "left" | "right" | "up" | "down") {
    const from = this.columnOf(id);
    const to = this.target(id, dir);
    if (!from || !to) return;
    const op: Op = { kind: "move", seq: ++this.seq, id, column: to.column, index: to.index };
    this.beginWrite(op, [from, to.column], { moveError: "" });
    api.moveCard(id, to.column, to.index).then(
      res => {
        if (!this.alive) return;
        const column = isColumn(res?.column) ? res.column : to.column;
        const index = typeof res?.index === "number" ? res.index : to.index;
        const cols = this.editCols(cols => {
          const at = locate(cols, id);
          if (!at) return;
          const [moved] = cols[at.column].cards.splice(at.index, 1);
          const target = cols[column].cards;
          target.splice(clamp(index, 0, target.length), 0, moved);
        });
        this.endWrite(op, { cols });
      },
      (e: unknown) => {
        if (!this.alive) return;
        this.endWrite(op, { moveError: message(e) });
      },
    );
  }

  addCard(title: string) {
    if (this.state.cols.todo.status !== "ready") return;
    const op: Op = { kind: "add", seq: ++this.seq, title };
    this.beginWrite(op, ["todo"], { addError: "" });
    api.addCard("todo", title).then(
      res => {
        if (!this.alive) return;
        const cols = this.editCols(cols => {
          if (!locate(cols, res.id)) cols.todo.cards.push({ id: res.id, title: res.title ?? title, done: 0, total: 0 });
        });
        this.endWrite(op, { cols });
      },
      (e: unknown) => {
        if (!this.alive) return;
        this.endWrite(op, { addError: message(e) });
      },
    );
  }

  rename(title: string) {
    const id = this.state.selected;
    const from = id === null ? null : this.columnOf(id);
    if (id === null || !from) return;
    const op: Op = { kind: "rename", seq: ++this.seq, id, title };
    this.beginWrite(op, [from], { renameError: null });
    api.renameCard(id, title).then(
      res => {
        if (!this.alive) return;
        const newTitle = typeof res?.title === "string" ? res.title : title;
        this.endWrite(op, { cols: this.editBaseCard(id, k => ({ ...k, title: newTitle })) });
      },
      (e: unknown) => {
        if (!this.alive) return;
        this.endWrite(op, { renameError: { cardId: id, message: message(e) } });
      },
    );
  }

  archive() {
    const id = this.state.selected;
    const from = id === null ? null : this.columnOf(id);
    if (id === null || !from) return;
    const op: Op = { kind: "archive", seq: ++this.seq, id };
    this.beginWrite(op, [from], { archiveError: "", selected: null, renameError: null, itemError: null });
    api.archiveCard(id).then(
      () => {
        if (!this.alive) return;
        const cols = this.editCols(cols => {
          const at = locate(cols, id);
          if (at) cols[at.column].cards.splice(at.index, 1);
        });
        this.endWrite(op, { cols });
      },
      (e: unknown) => {
        if (!this.alive) return;
        this.endWrite(op, { archiveError: message(e) });
      },
    );
  }

  toggle(itemId: number) {
    const d = this.view.detail;
    if (!d) return;
    const item = d.list.items.find(i => i.id === itemId);
    if (!item) return;
    const cardId = d.id;
    const done = !item.done;
    const op: Op = { kind: "toggle", seq: ++this.seq, cardId, itemId, done, delta: done ? 1 : -1 };
    this.beginWrite(op, [d.column], { itemError: null }, cardId);
    api.toggleItem(cardId, itemId, done).then(
      res => {
        if (!this.alive) return;
        const nowDone = typeof res?.done === "boolean" ? res.done : done;
        let delta = op.delta;
        let lists = this.state.lists;
        const base = lists.get(cardId);
        if (base?.status === "ready") {
          const i = base.items.findIndex(x => x.id === itemId);
          delta = i >= 0 ? Number(nowDone) - Number(base.items[i].done) : 0;
          if (i >= 0) {
            const items = [...base.items];
            items[i] = { ...items[i], done: nowDone };
            lists = new Map(lists);
            (lists as Map<number, ListBase>).set(cardId, { ...base, items });
          }
        }
        const cols = this.editBaseCard(cardId, k => ({ ...k, done: clamp(k.done + delta, 0, k.total) }));
        this.endWrite(op, { cols, lists }, cardId);
      },
      (e: unknown) => {
        if (!this.alive) return;
        this.endWrite(op, { itemError: { cardId, message: message(e) } }, cardId);
      },
    );
  }

  addItem(text: string) {
    const d = this.view.detail;
    if (!d) return;
    const cardId = d.id;
    const op: Op = { kind: "addItem", seq: ++this.seq, cardId, text };
    this.beginWrite(op, [d.column], { itemError: null }, cardId);
    api.addItem(cardId, text).then(
      item => {
        if (!this.alive) return;
        let lists = this.state.lists;
        const base = lists.get(cardId);
        if (base?.status === "ready" && !base.items.some(x => x.id === item.id)) {
          lists = new Map(lists);
          (lists as Map<number, ListBase>).set(cardId, { ...base, items: [...base.items, { id: item.id, text: item.text ?? text, done: !!item.done }] });
        }
        const cols = this.editBaseCard(cardId, k => ({ ...k, total: k.total + 1, done: k.done + (item.done ? 1 : 0) }));
        this.endWrite(op, { cols, lists }, cardId);
      },
      (e: unknown) => {
        if (!this.alive) return;
        this.endWrite(op, { itemError: { cardId, message: message(e) } }, cardId);
      },
    );
  }
}
