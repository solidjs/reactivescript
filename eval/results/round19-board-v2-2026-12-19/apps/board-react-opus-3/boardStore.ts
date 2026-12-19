import * as api from "./api.js";
import type { Card, Column, Item } from "./api";

export const COLUMNS: Column[] = ["todo", "doing", "done"];
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

type ColState = {
  status: "loading" | "error" | "ok";
  error: string;
  cards: Card[];
  /** sequence number of the request whose answer is the base */
  issuedAt: number;
  /** sequence number of the latest request asked */
  latest: number;
};

type ChecklistState = {
  cardId: number;
  epoch: number;
  status: "loading" | "error" | "ok";
  error: string;
  items: Item[];
  issuedAt: number;
  latest: number;
};

type OpBase = { key: number; confirmedAt: number | null };
export type Op = OpBase &
  (
    | { kind: "move"; id: number; to: Column; index: number }
    | { kind: "add"; title: string; card: Card | null }
    | { kind: "rename"; id: number; title: string }
    | { kind: "archive"; id: number }
    | { kind: "toggle"; cardId: number; itemId: number; done: boolean; prev: boolean }
    | { kind: "addItem"; cardId: number; text: string; item: Item | null }
  );

type ScopedError = { epoch: number; message: string } | null;

export type BoardState = {
  cols: Record<Column, ColState>;
  ops: Op[];
  selectedId: number | null;
  epoch: number;
  checklist: ChecklistState | null;
  moveError: string | null;
  addError: string | null;
  archiveError: string | null;
  renameError: ScopedError;
  itemError: ScopedError;
};

export type VCard = { key: string; id: number | null; title: string; done: number; total: number; adding: boolean };
export type VItem = { key: string; id: number | null; text: string; done: boolean; adding: boolean };

const emptyCol = (): ColState => ({ status: "loading", error: "", cards: [], issuedAt: 0, latest: 0 });

const reflected = (op: Op, at: number) => op.confirmedAt !== null && at > op.confirmedAt;

/** The board as shown: the server's columns with the writes not yet reflected in them applied on top. */
export function boardView(s: BoardState): Record<Column, VCard[]> {
  const cols: Record<Column, VCard[]> = { todo: [], doing: [], done: [] };
  const baseColumn = new Map<number, Column>();
  for (const c of COLUMNS) {
    for (const card of s.cols[c].cards) {
      cols[c].push({ key: `c${card.id}`, id: card.id, title: card.title, done: card.done, total: card.total, adding: false });
      baseColumn.set(card.id, c);
    }
  }
  const minIssued = Math.min(...COLUMNS.map(c => s.cols[c].issuedAt));
  const find = (id: number): VCard | undefined => {
    for (const c of COLUMNS) {
      const v = cols[c].find(x => x.id === id);
      if (v) return v;
    }
    return undefined;
  };
  const remove = (id: number): VCard | undefined => {
    let found: VCard | undefined;
    for (const c of COLUMNS) {
      const i = cols[c].findIndex(x => x.id === id);
      if (i >= 0) {
        found ??= cols[c][i];
        cols[c] = cols[c].filter(x => x.id !== id);
      }
    }
    return found;
  };
  const columnReflects = (op: Op, id: number) => {
    const c = baseColumn.get(id);
    return c ? reflected(op, s.cols[c].issuedAt) : false;
  };
  for (const op of s.ops) {
    switch (op.kind) {
      case "move": {
        if (reflected(op, minIssued)) break;
        const card = remove(op.id);
        if (!card) break;
        const list = [...cols[op.to]];
        list.splice(Math.max(0, Math.min(op.index, list.length)), 0, card);
        cols[op.to] = list;
        break;
      }
      case "add": {
        if (!op.card) {
          cols.todo = [...cols.todo, { key: `t${op.key}`, id: null, title: op.title, done: 0, total: 0, adding: true }];
        } else if (!reflected(op, minIssued) && !find(op.card.id)) {
          const c = op.card;
          cols.todo = [...cols.todo, { key: `c${c.id}`, id: c.id, title: c.title, done: c.done, total: c.total, adding: false }];
        }
        break;
      }
      case "rename": {
        if (reflected(op, minIssued)) break;
        const card = find(op.id);
        if (card) card.title = op.title;
        break;
      }
      case "archive": {
        if (reflected(op, minIssued)) break;
        remove(op.id);
        break;
      }
      case "toggle": {
        if (columnReflects(op, op.cardId)) break;
        const card = find(op.cardId);
        if (card) card.done += Number(op.done) - Number(op.prev);
        break;
      }
      case "addItem": {
        if (columnReflects(op, op.cardId)) break;
        const card = find(op.cardId);
        if (card) card.total += 1;
        break;
      }
    }
  }
  return cols;
}

/** The selected card's checklist as shown. */
export function checklistView(s: BoardState): VItem[] {
  const cl = s.checklist;
  if (!cl) return [];
  let items: VItem[] = cl.items.map(i => ({ key: `i${i.id}`, id: i.id, text: i.text, done: i.done, adding: false }));
  for (const op of s.ops) {
    if (op.kind === "toggle" && op.cardId === cl.cardId) {
      if (reflected(op, cl.issuedAt)) continue;
      items = items.map(i => (i.id === op.itemId ? { ...i, done: op.done } : i));
    } else if (op.kind === "addItem" && op.cardId === cl.cardId) {
      if (!op.item) {
        items = [...items, { key: `t${op.key}`, id: null, text: op.text, done: false, adding: true }];
      } else if (!reflected(op, cl.issuedAt) && !items.some(i => i.id === op.item?.id)) {
        items = [...items, { key: `i${op.item.id}`, id: op.item.id, text: op.item.text, done: op.item.done, adding: false }];
      }
    }
  }
  return items;
}

export class BoardStore {
  private state: BoardState = {
    cols: { todo: emptyCol(), doing: emptyCol(), done: emptyCol() },
    ops: [],
    selectedId: null,
    epoch: 0,
    checklist: null,
    moveError: null,
    addError: null,
    archiveError: null,
    renameError: null,
    itemError: null,
  };
  private listeners = new Set<() => void>();
  private seq = 0;
  private opKey = 0;
  private started = false;
  private alive = false;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  getSnapshot = () => this.state;

  start() {
    this.alive = true;
    if (this.started) return;
    this.started = true;
    for (const c of COLUMNS) this.loadColumn(c);
  }
  stop() {
    this.alive = false;
  }

  private set(next: Partial<BoardState>) {
    if (!this.alive) return;
    this.state = this.prune({ ...this.state, ...next });
    for (const fn of this.listeners) fn();
  }

  /** Forget confirmed writes once every answer they could still matter to was asked after them. */
  private prune(s: BoardState): BoardState {
    const minIssued = Math.min(...COLUMNS.map(c => s.cols[c].issuedAt));
    const ops = s.ops.filter(op => {
      if (!reflected(op, minIssued)) return true;
      if ((op.kind === "toggle" || op.kind === "addItem") && s.checklist && s.checklist.cardId === op.cardId)
        return !reflected(op, s.checklist.issuedAt);
      return false;
    });
    return ops.length === s.ops.length ? s : { ...s, ops };
  }

  private setCol(c: Column, patch: Partial<ColState>) {
    this.set({ cols: { ...this.state.cols, [c]: { ...this.state.cols[c], ...patch } } });
  }

  private loadColumn(c: Column, showLoading = false) {
    const at = ++this.seq;
    if (showLoading) this.setCol(c, { status: "loading", error: "", latest: at });
    else this.setCol(c, { latest: at });
    api.fetchCards(c).then(
      cards => {
        if (at <= this.state.cols[c].issuedAt) return;
        this.setCol(c, { status: "ok", error: "", cards, issuedAt: at });
      },
      (e: unknown) => {
        const cur = this.state.cols[c];
        if (cur.status === "ok" || at !== cur.latest) return;
        this.setCol(c, { status: "error", error: message(e) });
      },
    );
  }

  retry(c: Column) {
    this.loadColumn(c, true);
  }

  private reloadBoard() {
    for (const c of COLUMNS) this.loadColumn(c);
  }

  private addOp(op: Op, extra: Partial<BoardState> = {}) {
    this.set({ ...extra, ops: [...this.state.ops, op] });
  }
  private confirmOp(key: number, patch: Partial<Op> = {}) {
    const at = ++this.seq;
    this.set({ ops: this.state.ops.map(o => (o.key === key ? ({ ...o, ...patch, confirmedAt: at } as Op) : o)) });
  }
  private dropOp(key: number, extra: Partial<BoardState> = {}) {
    const ops = this.state.ops;
    const dropped = ops.find(o => o.key === key);
    let next = ops.filter(o => o.key !== key);
    if (dropped?.kind === "toggle") {
      // The next toggle of the same item was based on this one: it now starts from what this one started from.
      const i = next.findIndex(o => o.key > key && o.kind === "toggle" && o.cardId === dropped.cardId && o.itemId === dropped.itemId);
      if (i >= 0) next = next.map((o, j) => (j === i ? { ...o, prev: dropped.prev } as Op : o));
    }
    this.set({ ...extra, ops: next });
  }

  move(id: number, to: Column, index: number) {
    const key = ++this.opKey;
    this.addOp({ key, confirmedAt: null, kind: "move", id, to, index }, { moveError: null });
    api.moveCard(id, to, index).then(
      () => {
        this.confirmOp(key);
        this.reloadBoard();
      },
      (e: unknown) => {
        this.dropOp(key, { moveError: message(e) });
        this.reloadBoard();
      },
    );
  }

  addCard(title: string) {
    const key = ++this.opKey;
    this.addOp({ key, confirmedAt: null, kind: "add", title, card: null }, { addError: null });
    api.addCard("todo", title).then(
      res => {
        this.confirmOp(key, { card: { id: res.id, title: res.title, done: 0, total: 0 } } as Partial<Op>);
        this.reloadBoard();
      },
      (e: unknown) => {
        this.dropOp(key, { addError: message(e) });
        this.reloadBoard();
      },
    );
  }

  rename(id: number, title: string) {
    const key = ++this.opKey;
    const epoch = this.state.epoch;
    this.addOp({ key, confirmedAt: null, kind: "rename", id, title }, { renameError: null });
    api.renameCard(id, title).then(
      () => {
        this.confirmOp(key);
        this.reloadBoard();
      },
      (e: unknown) => {
        this.dropOp(key, this.state.epoch === epoch ? { renameError: { epoch, message: message(e) } } : {});
        this.reloadBoard();
      },
    );
  }

  archive(id: number) {
    const key = ++this.opKey;
    const deselect = this.state.selectedId === id;
    this.addOp(
      { key, confirmedAt: null, kind: "archive", id },
      deselect ? { archiveError: null, selectedId: null, epoch: this.state.epoch + 1, checklist: null } : { archiveError: null },
    );
    api.archiveCard(id).then(
      () => {
        this.confirmOp(key);
        this.reloadBoard();
      },
      (e: unknown) => {
        this.dropOp(key, { archiveError: message(e) });
        this.reloadBoard();
      },
    );
  }

  select(id: number) {
    if (this.state.selectedId === id) return;
    const epoch = this.state.epoch + 1;
    this.set({
      selectedId: id,
      epoch,
      renameError: null,
      itemError: null,
      checklist: { cardId: id, epoch, status: "loading", error: "", items: [], issuedAt: 0, latest: 0 },
    });
    this.loadChecklist(id);
  }

  private loadChecklist(id: number) {
    const cl = this.state.checklist;
    if (!cl || cl.cardId !== id) return;
    const at = ++this.seq;
    const epoch = cl.epoch;
    this.set({ checklist: { ...cl, latest: at } });
    api.fetchChecklist(id).then(
      items => {
        const cur = this.state.checklist;
        if (!cur || cur.epoch !== epoch || at <= cur.issuedAt) return;
        this.set({ checklist: { ...cur, status: "ok", error: "", items, issuedAt: at } });
      },
      (e: unknown) => {
        const cur = this.state.checklist;
        if (!cur || cur.epoch !== epoch || cur.status === "ok" || at !== cur.latest) return;
        this.set({ checklist: { ...cur, status: "error", error: message(e) } });
      },
    );
  }

  private afterItemWrite(cardId: number) {
    this.reloadBoard();
    this.loadChecklist(cardId);
  }

  toggle(cardId: number, itemId: number, prev: boolean) {
    const key = ++this.opKey;
    const epoch = this.state.epoch;
    const done = !prev;
    this.addOp({ key, confirmedAt: null, kind: "toggle", cardId, itemId, done, prev }, { itemError: null });
    api.toggleItem(cardId, itemId, done).then(
      () => {
        this.confirmOp(key);
        this.afterItemWrite(cardId);
      },
      (e: unknown) => {
        this.dropOp(key, this.state.epoch === epoch ? { itemError: { epoch, message: message(e) } } : {});
        this.afterItemWrite(cardId);
      },
    );
  }

  addItem(cardId: number, text: string) {
    const key = ++this.opKey;
    const epoch = this.state.epoch;
    this.addOp({ key, confirmedAt: null, kind: "addItem", cardId, text, item: null }, { itemError: null });
    api.addItem(cardId, text).then(
      item => {
        this.confirmOp(key, { item: { id: item.id, text: item.text, done: item.done } } as Partial<Op>);
        this.afterItemWrite(cardId);
      },
      (e: unknown) => {
        this.dropOp(key, this.state.epoch === epoch ? { itemError: { epoch, message: message(e) } } : {});
        this.afterItemWrite(cardId);
      },
    );
  }
}
