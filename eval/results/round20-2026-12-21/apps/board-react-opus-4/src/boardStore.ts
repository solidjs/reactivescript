// The board page's state: what the server last said (the "base") plus the writes this page has made on top of it.
//
// Every write is kept as an operation. A pending operation is always shown. An accepted one keeps being shown until a
// fetch that was asked after the server accepted it has landed (that answer already includes it). A declined one is
// dropped, so the screen goes back to the base with the other operations on top. This keeps optimistic updates,
// out-of-order answers and other people's changes (picked up by re-asking after our writes settle) from fighting.
import * as api from "./api.js";
import type { Card, Column, Item } from "./api";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

export type Status = "loading" | "error" | "ok";

interface ColState {
  status: Status;
  cards: Card[];
  error: string;
  /** clock value at which the fetch behind `cards` was asked */
  baseAt: number;
  /** clock value of the latest fetch asked */
  latestAt: number;
}

type OpState = "pending" | "accepted";
interface OpBase { seq: number; state: OpState; acceptedAt: number }
type BoardOp =
  | (OpBase & { kind: "move"; cardId: number; to: Column; index: number })
  | (OpBase & { kind: "add"; title: string; cardId: number | null })
  | (OpBase & { kind: "rename"; cardId: number; title: string })
  | (OpBase & { kind: "archive"; cardId: number });
type ItemOp =
  | (OpBase & { kind: "toggle"; cardId: number; itemId: number; done: boolean; basePrev: boolean })
  | (OpBase & { kind: "addItem"; cardId: number; text: string; item: Item | null });

interface ChecklistState {
  cardId: number;
  status: Status;
  items: Item[];
  error: string;
  baseAt: number;
  latestAt: number;
}

export interface CardError { cardId: number; message: string }

export interface BoardState {
  cols: Record<Column, ColState>;
  ops: BoardOp[];
  itemOps: ItemOp[];
  selected: number | null;
  checklist: ChecklistState | null;
  moveError: string | null;
  addError: string | null;
  archiveError: string | null;
  renameError: CardError | null;
  itemError: CardError | null;
}

export interface ViewCard { key: string; id: number | null; title: string; done: number; total: number }
export interface ViewColumn { column: Column; status: Status; error: string; cards: ViewCard[] }
export interface ViewItem { key: string; id: number | null; text: string; done: boolean }
export interface ViewChecklist { status: Status; error: string; items: ViewItem[] }
export interface ViewSelected { card: ViewCard & { id: number }; column: Column }
export interface BoardView {
  columns: Record<Column, ViewColumn>;
  selected: ViewSelected | null;
  checklist: ViewChecklist | null;
}

export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const emptyCol = (): ColState => ({ status: "loading", cards: [], error: "", baseAt: 0, latestAt: 0 });

function boardLists(state: BoardState): Record<Column, ViewCard[]> {
  const lists: Record<Column, ViewCard[]> = { todo: [], doing: [], done: [] };
  for (const c of COLUMNS) lists[c] = state.cols[c].cards.map(card => ({ key: `c${card.id}`, ...card }));
  const anyStale = (at: number) => COLUMNS.some(c => state.cols[c].baseAt < at);
  const find = (id: number): { c: Column; i: number } | null => {
    for (const c of COLUMNS) {
      const i = lists[c].findIndex(x => x.id === id);
      if (i >= 0) return { c, i };
    }
    return null;
  };

  for (const op of state.ops) {
    if (op.state === "accepted" && !anyStale(op.acceptedAt)) continue;
    switch (op.kind) {
      case "move": {
        const loc = find(op.cardId);
        if (!loc) break;
        const [card] = lists[loc.c].splice(loc.i, 1);
        const target = lists[op.to];
        target.splice(Math.min(op.index, target.length), 0, card);
        break;
      }
      case "add":
        if (op.cardId === null) lists.todo.push({ key: `new${op.seq}`, id: null, title: op.title, done: 0, total: 0 });
        else if (!find(op.cardId)) lists.todo.push({ key: `c${op.cardId}`, id: op.cardId, title: op.title, done: 0, total: 0 });
        break;
      case "rename": {
        const loc = find(op.cardId);
        if (loc) lists[loc.c][loc.i] = { ...lists[loc.c][loc.i], title: op.title };
        break;
      }
      case "archive": {
        const loc = find(op.cardId);
        if (loc) lists[loc.c].splice(loc.i, 1);
        break;
      }
    }
  }

  // Checklist writes change the cards' counts.
  const baseColOf = (id: number) => COLUMNS.find(c => state.cols[c].cards.some(x => x.id === id));
  const itemApplies = (op: ItemOp) => {
    if (op.state === "pending") return true;
    const col = baseColOf(op.cardId);
    return col ? state.cols[col].baseAt < op.acceptedAt : anyStale(op.acceptedAt);
  };
  const adjust = (cardId: number, done: number, total: number) => {
    const loc = find(cardId);
    if (!loc) return;
    const card = lists[loc.c][loc.i];
    lists[loc.c][loc.i] = { ...card, done: card.done + done, total: card.total + total };
  };
  const known = new Map<string, boolean>();
  for (const op of state.itemOps) {
    if (op.kind === "toggle") {
      const k = `${op.cardId}:${op.itemId}`;
      const prior = known.has(k) ? known.get(k)! : op.basePrev;
      known.set(k, op.done);
      if (prior !== op.done && itemApplies(op)) adjust(op.cardId, op.done ? 1 : -1, 0);
    } else if (itemApplies(op)) {
      adjust(op.cardId, 0, 1);
    }
  }
  return lists;
}

function checklistView(state: BoardState): ViewChecklist | null {
  const cl = state.checklist;
  if (!cl || cl.cardId !== state.selected) return null;
  const items: ViewItem[] = cl.items.map(i => ({ key: `i${i.id}`, ...i }));
  for (const op of state.itemOps) {
    if (op.cardId !== cl.cardId) continue;
    if (op.state === "accepted" && cl.baseAt >= op.acceptedAt) continue;
    if (op.kind === "toggle") {
      const i = items.findIndex(x => x.id === op.itemId);
      if (i >= 0) items[i] = { ...items[i], done: op.done };
    } else if (op.item === null) {
      items.push({ key: `new${op.seq}`, id: null, text: op.text, done: false });
    } else if (!items.some(x => x.id === op.item!.id)) {
      items.push({ key: `i${op.item.id}`, ...op.item });
    }
  }
  return { status: cl.status, error: cl.error, items };
}

export function deriveView(state: BoardState): BoardView {
  const lists = boardLists(state);
  const columns = {} as Record<Column, ViewColumn>;
  for (const c of COLUMNS) {
    const col = state.cols[c];
    columns[c] = { column: c, status: col.status, error: col.error, cards: col.status === "ok" ? lists[c] : [] };
  }
  let selected: ViewSelected | null = null;
  if (state.selected !== null) {
    for (const c of COLUMNS) {
      const card = columns[c].cards.find(x => x.id === state.selected);
      if (card) selected = { card: { ...card, id: state.selected }, column: c };
    }
  }
  return { columns, selected, checklist: selected ? checklistView(state) : null };
}

export type Direction = "left" | "right" | "up" | "down";

/** where a move button would take the card, or null when it has nowhere to go (or may not go now) */
export function moveTarget(view: BoardView, column: Column, index: number, dir: Direction): { to: Column; index: number } | null {
  const cards = view.columns[column].cards;
  const ci = COLUMNS.indexOf(column);
  if (dir === "up" || dir === "down") {
    const j = dir === "up" ? index - 1 : index + 1;
    if (j < 0 || j >= cards.length || cards[j].id === null) return null;
    return { to: column, index: j };
  }
  const to = COLUMNS[dir === "left" ? ci - 1 : ci + 1];
  if (!to) return null;
  return { to, index: view.columns[to].cards.length };
}

/** whether a sideways move is blocked right now (target not loaded, or Doing is at its limit) */
export function moveBlocked(view: BoardView, to: Column): boolean {
  const target = view.columns[to];
  if (target.status !== "ok") return true;
  return to === "doing" && target.cards.length >= WIP_LIMIT;
}

export class BoardStore {
  private state: BoardState = {
    cols: { todo: emptyCol(), doing: emptyCol(), done: emptyCol() },
    ops: [],
    itemOps: [],
    selected: null,
    checklist: null,
    moveError: null,
    addError: null,
    archiveError: null,
    renameError: null,
    itemError: null,
  };
  private clock = 0;
  private started = false;
  private listeners = new Set<() => void>();

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };
  getSnapshot = () => this.state;

  private set(fn: (s: BoardState) => BoardState) {
    this.state = this.prune(fn(this.state));
    for (const l of this.listeners) l();
  }

  /** drop accepted operations that every relevant fetch already includes (only while nothing is pending) */
  private prune(s: BoardState): BoardState {
    if (s.ops.some(o => o.state === "pending") || s.itemOps.some(o => o.state === "pending")) return s;
    const minBase = Math.min(...COLUMNS.map(c => s.cols[c].baseAt));
    const ops = s.ops.filter(o => o.acceptedAt > minBase);
    const itemOps = s.itemOps.filter(o => o.acceptedAt > minBase || (s.checklist?.cardId === o.cardId && o.acceptedAt > s.checklist.baseAt));
    if (ops.length === s.ops.length && itemOps.length === s.itemOps.length) return s;
    return { ...s, ops, itemOps };
  }

  start() {
    if (this.started) return;
    this.started = true;
    for (const c of COLUMNS) this.fetchColumn(c, true);
  }

  retry(c: Column) {
    this.fetchColumn(c, true);
  }

  private fetchColumn(c: Column, showLoading: boolean) {
    const at = ++this.clock;
    this.set(s => {
      const col = s.cols[c];
      const next = showLoading && col.status !== "ok" ? { ...col, status: "loading" as const, error: "", latestAt: at } : { ...col, latestAt: at };
      return { ...s, cols: { ...s.cols, [c]: next } };
    });
    api.fetchCards(c).then(
      cards => this.set(s => {
        const col = s.cols[c];
        if (at <= col.baseAt) return s;
        return { ...s, cols: { ...s.cols, [c]: { ...col, status: "ok", cards, error: "", baseAt: at } } };
      }),
      err => this.set(s => {
        const col = s.cols[c];
        if (col.status === "ok" || col.latestAt !== at) return s;   // a background re-ask failing keeps what we show
        return { ...s, cols: { ...s.cols, [c]: { ...col, status: "error", error: messageOf(err) } } };
      }),
    );
  }

  private fetchChecklist(cardId: number, showLoading: boolean) {
    const at = ++this.clock;
    this.set(s => {
      if (s.checklist?.cardId === cardId && !showLoading) return { ...s, checklist: { ...s.checklist, latestAt: at } };
      return { ...s, checklist: { cardId, status: "loading", items: [], error: "", baseAt: 0, latestAt: at } };
    });
    api.fetchChecklist(cardId).then(
      items => this.set(s => {
        const cl = s.checklist;
        if (!cl || cl.cardId !== cardId || at <= cl.baseAt) return s;
        return { ...s, checklist: { ...cl, status: "ok", items, error: "", baseAt: at } };
      }),
      err => this.set(s => {
        const cl = s.checklist;
        if (!cl || cl.cardId !== cardId || cl.status === "ok" || cl.latestAt !== at) return s;
        return { ...s, checklist: { ...cl, status: "error", error: messageOf(err) } };
      }),
    );
  }

  /** once none of our board writes are out, ask the server for the columns again (others may have changed them) */
  private refreshBoard() {
    const s = this.state;
    if (s.ops.some(o => o.state === "pending") || s.itemOps.some(o => o.state === "pending")) return;
    for (const c of COLUMNS) this.fetchColumn(c, false);
  }

  private refreshChecklist(cardId: number) {
    const s = this.state;
    if (s.checklist?.cardId !== cardId || s.selected !== cardId) return;
    if (s.itemOps.some(o => o.state === "pending" && o.cardId === cardId)) return;
    this.fetchChecklist(cardId, false);
  }

  private acceptOp(seq: number, patch: (op: BoardOp) => BoardOp = op => op) {
    const at = ++this.clock;
    this.set(s => ({ ...s, ops: s.ops.map(o => (o.seq === seq ? { ...patch(o), state: "accepted", acceptedAt: at } : o)) }));
    this.refreshBoard();
  }

  private declineOp(seq: number, error: Partial<BoardState>) {
    this.set(s => ({ ...s, ...error, ops: s.ops.filter(o => o.seq !== seq) }));
    this.refreshBoard();
  }

  private acceptItemOp(seq: number, cardId: number, patch: (op: ItemOp) => ItemOp = op => op) {
    const at = ++this.clock;
    this.set(s => ({ ...s, itemOps: s.itemOps.map(o => (o.seq === seq ? { ...patch(o), state: "accepted", acceptedAt: at } : o)) }));
    this.refreshChecklist(cardId);
    this.refreshBoard();
  }

  private declineItemOp(seq: number, cardId: number, err: unknown) {
    this.set(s => ({ ...s, itemError: { cardId, message: messageOf(err) }, itemOps: s.itemOps.filter(o => o.seq !== seq) }));
    this.refreshChecklist(cardId);
    this.refreshBoard();
  }

  select(cardId: number) {
    if (this.state.selected === cardId) return;
    this.set(s => ({ ...s, selected: cardId, renameError: null, itemError: null }));
    this.fetchChecklist(cardId, true);
  }

  move(cardId: number, dir: Direction) {
    const view = deriveView(this.state);
    for (const c of COLUMNS) {
      const index = view.columns[c].cards.findIndex(x => x.id === cardId);
      if (index < 0) continue;
      const target = moveTarget(view, c, index, dir);
      if (!target) return;
      if (target.to !== c && moveBlocked(view, target.to)) return;
      const seq = ++this.clock;
      this.set(s => ({
        ...s,
        moveError: null,
        ops: [...s.ops, { kind: "move", seq, state: "pending", acceptedAt: 0, cardId, to: target.to, index: target.index }],
      }));
      api.moveCard(cardId, target.to, target.index).then(
        () => this.acceptOp(seq),
        err => this.declineOp(seq, { moveError: messageOf(err) }),
      );
      return;
    }
  }

  addCard(title: string) {
    const seq = ++this.clock;
    this.set(s => ({ ...s, addError: null, ops: [...s.ops, { kind: "add", seq, state: "pending", acceptedAt: 0, title, cardId: null }] }));
    api.addCard("todo", title).then(
      res => this.acceptOp(seq, op => (op.kind === "add" ? { ...op, cardId: res.id, title: res.title } : op)),
      err => this.declineOp(seq, { addError: messageOf(err) }),
    );
  }

  rename(cardId: number, title: string) {
    const seq = ++this.clock;
    this.set(s => ({ ...s, renameError: null, ops: [...s.ops, { kind: "rename", seq, state: "pending", acceptedAt: 0, cardId, title }] }));
    api.renameCard(cardId, title).then(
      res => this.acceptOp(seq, op => (op.kind === "rename" ? { ...op, title: res.title } : op)),
      err => this.declineOp(seq, { renameError: { cardId, message: messageOf(err) } }),
    );
  }

  archive(cardId: number) {
    const seq = ++this.clock;
    this.set(s => ({
      ...s,
      archiveError: null,
      selected: s.selected === cardId ? null : s.selected,
      checklist: s.selected === cardId ? null : s.checklist,
      renameError: null,
      itemError: null,
      ops: [...s.ops, { kind: "archive", seq, state: "pending", acceptedAt: 0, cardId }],
    }));
    api.archiveCard(cardId).then(
      () => this.acceptOp(seq),
      err => this.declineOp(seq, { archiveError: messageOf(err) }),
    );
  }

  toggleItem(cardId: number, itemId: number) {
    const cl = checklistView(this.state);
    const item = cl?.items.find(i => i.id === itemId);
    if (!cl || !item || this.state.selected !== cardId) return;
    const baseItem = this.state.checklist?.items.find(i => i.id === itemId);
    const done = !item.done;
    const seq = ++this.clock;
    this.set(s => ({
      ...s,
      itemError: null,
      itemOps: [...s.itemOps, { kind: "toggle", seq, state: "pending", acceptedAt: 0, cardId, itemId, done, basePrev: baseItem ? baseItem.done : item.done }],
    }));
    api.toggleItem(cardId, itemId, done).then(
      () => this.acceptItemOp(seq, cardId),
      err => this.declineItemOp(seq, cardId, err),
    );
  }

  addItem(cardId: number, text: string) {
    const seq = ++this.clock;
    this.set(s => ({ ...s, itemError: null, itemOps: [...s.itemOps, { kind: "addItem", seq, state: "pending", acceptedAt: 0, cardId, text, item: null }] }));
    api.addItem(cardId, text).then(
      item => this.acceptItemOp(seq, cardId, op => (op.kind === "addItem" ? { ...op, item } : op)),
      err => this.declineItemOp(seq, cardId, err),
    );
  }
}
