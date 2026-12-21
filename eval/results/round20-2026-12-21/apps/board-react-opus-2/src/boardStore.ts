import { addCard, addItem, archiveCard, fetchCards, fetchChecklist, moveCard, renameCard, toggleItem } from "./api.js";
import type { Card, Column, Item } from "./api";
import { Store, errorMessage, type Load } from "./store";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

/*
 * The board keeps what the server last said (the base) and a list of the user's writes (ops) laid over it.
 * The screen is always base + ops, so a declined write is undone by dropping its op, whatever else happened
 * meanwhile, and a late or out-of-order answer never tears the screen.
 * An accepted op stays laid over the base until the resources it touched have been fetched again by a request
 * sent after it was accepted; those re-fetches are put off until none of the user's writes is in flight.
 */
type OpCommon = {
  opId: number;
  state: "pending" | "accepted";
  acceptClock: number;
  /** columns still to be re-fetched before the op's effect on the cards can be dropped */
  cols: Column[];
  /** the card's checklist still has to be re-fetched before the op's effect on it can be dropped */
  check: boolean;
};
type Op = OpCommon &
  (
    | { kind: "move"; cardId: number; to: Column; index: number }
    | { kind: "add"; title: string; id: number | null }
    | { kind: "rename"; cardId: number; title: string }
    | { kind: "archive"; cardId: number }
    | { kind: "toggle"; cardId: number; itemId: number; done: boolean; baseDone: boolean }
    | { kind: "addItem"; cardId: number; text: string; item: Item | null }
  );

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type NewOp = DistributiveOmit<Op, keyof OpCommon> & { cols: Column[]; check: boolean };

export type BoardState = {
  cols: Record<Column, Load<Card[]>>;
  ops: Op[];
  selectedId: number | null;
  check: (Load<Item[]> & { cardId: number }) | null;
  moveError: string;
  addError: string;
  archiveError: string;
  renameError: string;
  itemError: string;
};

export type CardView = { key: string; id: number | null; title: string; done: number; total: number; adding: boolean };
export type ItemView = { key: string; id: number | null; text: string; done: boolean; adding: boolean };
export type BoardView = {
  /** null while the column loads or after it failed */
  cols: Record<Column, CardView[] | null>;
  selected: { card: CardView; column: Column } | null;
  /** null unless the selected card's checklist has loaded */
  items: ItemView[] | null;
};

const cardActive = (op: Op) => op.state === "pending" || op.cols.length > 0;
const checkActive = (op: Op) => (op.kind === "toggle" || op.kind === "addItem") && (op.state === "pending" || op.check);
const alive = (op: Op) => cardActive(op) || checkActive(op);

const emptyLoad = <T,>(data: T): Load<T> => ({ status: "loading", error: "", data, req: 0, reqClock: 0 });

function findCard(lists: Record<Column, CardView[]>, id: number): { column: Column; index: number } | null {
  for (const column of COLUMNS) {
    const index = lists[column].findIndex(c => c.id === id);
    if (index >= 0) return { column, index };
  }
  return null;
}

export function boardView(s: BoardState): BoardView {
  const lists = {} as Record<Column, CardView[]>;
  for (const c of COLUMNS) {
    const col = s.cols[c];
    lists[c] = col.status === "ok"
      ? col.data.map(card => ({ key: `c${card.id}`, id: card.id, title: card.title, done: card.done, total: card.total, adding: false }))
      : [];
  }
  // item states as laid over so far, per "card:item", to count toggles once each
  const itemDone = new Map<string, boolean>();
  for (const op of s.ops) {
    if (!cardActive(op)) continue;
    switch (op.kind) {
      case "move": {
        const at = findCard(lists, op.cardId);
        if (!at || s.cols[op.to].status !== "ok") break;
        const [card] = lists[at.column].splice(at.index, 1);
        lists[op.to].splice(Math.min(op.index, lists[op.to].length), 0, card);
        break;
      }
      case "add":
        if (op.id === null) lists.todo.push({ key: `a${op.opId}`, id: null, title: op.title, done: 0, total: 0, adding: true });
        else if (!findCard(lists, op.id)) lists.todo.push({ key: `c${op.id}`, id: op.id, title: op.title, done: 0, total: 0, adding: false });
        break;
      case "rename": {
        const at = findCard(lists, op.cardId);
        if (at) lists[at.column][at.index] = { ...lists[at.column][at.index], title: op.title };
        break;
      }
      case "archive": {
        const at = findCard(lists, op.cardId);
        if (at) lists[at.column].splice(at.index, 1);
        break;
      }
      case "toggle": {
        const key = `${op.cardId}:${op.itemId}`;
        const prev = itemDone.get(key) ?? op.baseDone;
        itemDone.set(key, op.done);
        const at = findCard(lists, op.cardId);
        if (at && prev !== op.done) {
          const card = lists[at.column][at.index];
          lists[at.column][at.index] = { ...card, done: card.done + (op.done ? 1 : -1) };
        }
        break;
      }
      case "addItem": {
        const at = findCard(lists, op.cardId);
        if (at) {
          const card = lists[at.column][at.index];
          const done = op.item?.done ? 1 : 0;
          lists[at.column][at.index] = { ...card, total: card.total + 1, done: card.done + done };
        }
        if (op.item) itemDone.set(`${op.cardId}:${op.item.id}`, op.item.done);
        break;
      }
    }
  }

  const cols = {} as Record<Column, CardView[] | null>;
  for (const c of COLUMNS) cols[c] = s.cols[c].status === "ok" ? lists[c] : null;

  let selected: BoardView["selected"] = null;
  if (s.selectedId !== null) {
    const at = findCard(lists, s.selectedId);
    if (at && s.cols[at.column].status === "ok") selected = { card: lists[at.column][at.index], column: at.column };
  }

  let items: ItemView[] | null = null;
  const check = s.check;
  if (selected && check && check.cardId === s.selectedId && check.status === "ok") {
    items = check.data.map(it => ({ key: `i${it.id}`, id: it.id, text: it.text, done: it.done, adding: false }));
    for (const op of s.ops) {
      if (!checkActive(op) || (op.kind !== "toggle" && op.kind !== "addItem") || op.cardId !== check.cardId) continue;
      if (op.kind === "toggle") {
        const i = items.findIndex(it => it.id === op.itemId);
        if (i >= 0) items[i] = { ...items[i], done: op.done };
      } else if (op.item === null) {
        items.push({ key: `n${op.opId}`, id: null, text: op.text, done: false, adding: true });
      } else {
        const item = op.item;
        if (!items.some(it => it.id === item.id)) items.push({ key: `i${item.id}`, id: item.id, text: item.text, done: item.done, adding: false });
      }
    }
  }
  return { cols, selected, items };
}

export class BoardStore extends Store<BoardState> {
  private started = false;
  private opSeq = 0;
  private dirtyCols = new Set<Column>();
  private dirtyCheck = new Set<number>();

  constructor() {
    super({
      cols: { todo: emptyLoad([]), doing: emptyLoad([]), done: emptyLoad([]) },
      ops: [],
      selectedId: null,
      check: null,
      moveError: "",
      addError: "",
      archiveError: "",
      renameError: "",
      itemError: "",
    });
  }

  start = () => {
    if (this.started) return;
    this.started = true;
    for (const c of COLUMNS) this.loadColumn(c);
  };

  // ---- reads

  private loadColumn(column: Column) {
    const req = this.nextReq();
    const reqClock = this.tick();
    const cur = this.s.cols[column];
    const background = cur.status === "ok";
    this.set({ cols: { ...this.s.cols, [column]: { ...cur, status: background ? "ok" : "loading", error: "", req, reqClock } } });
    fetchCards(column).then(
      cards => {
        const col = this.s.cols[column];
        if (col.req !== req) return;
        const ops = this.s.ops
          .map(op => (op.state === "accepted" && op.acceptClock < reqClock && op.cols.includes(column)
            ? { ...op, cols: op.cols.filter(c => c !== column) }
            : op))
          .filter(alive);
        this.set({ cols: { ...this.s.cols, [column]: { ...col, status: "ok", error: "", data: cards } }, ops });
      },
      (e: unknown) => {
        const col = this.s.cols[column];
        if (col.req !== req) return;
        // a failed background refresh keeps what is on screen
        if (col.status === "ok") return;
        this.set({ cols: { ...this.s.cols, [column]: { ...col, status: "error", error: errorMessage(e) } } });
      },
    );
  }

  retry = (column: Column) => {
    if (this.s.cols[column].status !== "error") return;
    this.loadColumn(column);
  };

  private loadChecklist(cardId: number) {
    const req = this.nextReq();
    const reqClock = this.tick();
    const cur = this.s.check;
    const background = cur !== null && cur.cardId === cardId && cur.status === "ok";
    this.set({
      check: background
        ? { ...cur, req, reqClock }
        : { cardId, status: "loading", error: "", data: [], req, reqClock },
    });
    fetchChecklist(cardId).then(
      items => {
        const check = this.s.check;
        if (!check || check.cardId !== cardId || check.req !== req) return;
        const ops = this.s.ops
          .map(op => ((op.kind === "toggle" || op.kind === "addItem") && op.cardId === cardId && op.state === "accepted" && op.acceptClock < reqClock
            ? { ...op, check: false }
            : op))
          .filter(alive);
        this.set({ check: { ...check, status: "ok", error: "", data: items }, ops });
      },
      (e: unknown) => {
        const check = this.s.check;
        if (!check || check.cardId !== cardId || check.req !== req) return;
        if (check.status === "ok") return;
        this.set({ check: { ...check, status: "error", error: errorMessage(e) } });
      },
    );
  }

  /** re-fetch what settled writes touched, once none of the user's writes is in flight */
  private refreshWhenIdle() {
    if (this.s.ops.some(op => op.state === "pending")) return;
    const cols = [...this.dirtyCols];
    const checks = [...this.dirtyCheck];
    this.dirtyCols.clear();
    this.dirtyCheck.clear();
    for (const c of cols) if (this.s.cols[c].status === "ok") this.loadColumn(c);
    const check = this.s.check;
    if (check && check.status === "ok" && checks.includes(check.cardId)) this.loadChecklist(check.cardId);
  }

  // ---- writes

  private begin(op: NewOp, patch: Partial<BoardState>): number {
    this.opSeq += 1;
    const opId = this.opSeq;
    this.set({ ...patch, ops: [...this.s.ops, { ...op, opId, state: "pending", acceptClock: 0 } as Op] });
    return opId;
  }

  private markDirty(op: Op) {
    for (const c of op.cols) this.dirtyCols.add(c);
    if ((op.kind === "toggle" || op.kind === "addItem") && op.check) this.dirtyCheck.add(op.cardId);
  }

  private accept(opId: number, patch: (op: Op) => Op = op => op) {
    const op = this.s.ops.find(o => o.opId === opId);
    if (!op) return;
    const done = { ...patch(op), state: "accepted", acceptClock: this.tick() } as Op;
    this.markDirty(done);
    this.set({ ops: this.s.ops.map(o => (o.opId === opId ? done : o)).filter(alive) });
    this.refreshWhenIdle();
  }

  private decline(opId: number, patch: Partial<BoardState>) {
    const op = this.s.ops.find(o => o.opId === opId);
    if (!op) return;
    this.tick();
    this.markDirty(op);
    this.set({ ...patch, ops: this.s.ops.filter(o => o.opId !== opId) });
    this.refreshWhenIdle();
  }

  move = (cardId: number, dir: "left" | "right" | "up" | "down") => {
    const view = boardView(this.s);
    const lists = view.cols;
    let from: Column | null = null;
    let index = -1;
    for (const c of COLUMNS) {
      const i = lists[c]?.findIndex(card => card.id === cardId) ?? -1;
      if (i >= 0) { from = c; index = i; }
    }
    if (from === null) return;
    const fromList = lists[from] ?? [];
    let to: Column = from;
    let toIndex: number;
    if (dir === "up" || dir === "down") {
      toIndex = dir === "up" ? index - 1 : index + 1;
      if (toIndex < 0 || toIndex >= fromList.length) return;
    } else {
      const ci = COLUMNS.indexOf(from) + (dir === "left" ? -1 : 1);
      if (ci < 0 || ci >= COLUMNS.length) return;
      to = COLUMNS[ci];
      const target = lists[to];
      if (!target) return;
      if (to === "doing" && target.length >= WIP_LIMIT) return;
      toIndex = target.length;
    }
    const cols: Column[] = from === to ? [from] : [from, to];
    const opId = this.begin({ kind: "move", cardId, to, index: toIndex, cols, check: false }, { moveError: "" });
    moveCard(cardId, to, toIndex).then(
      () => this.accept(opId),
      (e: unknown) => this.decline(opId, { moveError: errorMessage(e) }),
    );
  };

  add = (title: string) => {
    if (this.s.cols.todo.status !== "ok") return;
    const opId = this.begin({ kind: "add", title, id: null, cols: ["todo"], check: false }, { addError: "" });
    addCard("todo", title).then(
      res => this.accept(opId, op => (op.kind === "add" ? { ...op, id: res.id, title: res.title ?? op.title } : op)),
      (e: unknown) => this.decline(opId, { addError: errorMessage(e) }),
    );
  };

  select = (cardId: number) => {
    if (this.s.selectedId === cardId) return;
    this.set({ selectedId: cardId, check: null, renameError: "", itemError: "" });
    this.loadChecklist(cardId);
  };

  private columnOf(cardId: number): Column | null {
    const view = boardView(this.s);
    for (const c of COLUMNS) if (view.cols[c]?.some(card => card.id === cardId)) return c;
    return null;
  }

  rename = (cardId: number, title: string) => {
    const column = this.columnOf(cardId);
    if (column === null) return;
    const opId = this.begin({ kind: "rename", cardId, title, cols: [column], check: false }, { renameError: "" });
    renameCard(cardId, title).then(
      res => this.accept(opId, op => (op.kind === "rename" ? { ...op, title: res.title ?? op.title } : op)),
      (e: unknown) => this.decline(opId, this.s.selectedId === cardId ? { renameError: errorMessage(e) } : {}),
    );
  };

  archive = (cardId: number) => {
    const column = this.columnOf(cardId);
    if (column === null) return;
    const opId = this.begin(
      { kind: "archive", cardId, cols: [column], check: false },
      { archiveError: "", selectedId: null, check: null, renameError: "", itemError: "" },
    );
    archiveCard(cardId).then(
      () => this.accept(opId),
      (e: unknown) => this.decline(opId, { archiveError: errorMessage(e) }),
    );
  };

  toggle = (cardId: number, itemId: number) => {
    const view = boardView(this.s);
    const check = this.s.check;
    const item = view.items?.find(it => it.id === itemId);
    const column = this.columnOf(cardId);
    if (!item || !check || check.cardId !== cardId || column === null) return;
    const baseDone = check.data.find(it => it.id === itemId)?.done ?? item.done;
    const done = !item.done;
    const opId = this.begin({ kind: "toggle", cardId, itemId, done, baseDone, cols: [column], check: true }, { itemError: "" });
    toggleItem(cardId, itemId, done).then(
      () => this.accept(opId),
      (e: unknown) => this.decline(opId, this.s.selectedId === cardId ? { itemError: errorMessage(e) } : {}),
    );
  };

  addItem = (cardId: number, text: string) => {
    const check = this.s.check;
    const column = this.columnOf(cardId);
    if (!check || check.cardId !== cardId || check.status !== "ok" || column === null) return;
    const opId = this.begin({ kind: "addItem", cardId, text, item: null, cols: [column], check: true }, { itemError: "" });
    addItem(cardId, text).then(
      res => this.accept(opId, op => (op.kind === "addItem" ? { ...op, item: { id: res.id, text: res.text ?? text, done: Boolean(res.done) } } : op)),
      (e: unknown) => this.decline(opId, this.s.selectedId === cardId ? { itemError: errorMessage(e) } : {}),
    );
  };
}
