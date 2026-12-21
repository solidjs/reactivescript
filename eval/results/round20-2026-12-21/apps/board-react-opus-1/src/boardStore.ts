import * as api from "./api.js";
import type { Card, Column, Item } from "./api.js";
import { Store, errorMessage } from "./store";

export const COLS: readonly Column[] = ["todo", "doing", "done"];
export const COL_NAME: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

export type Dir = "left" | "right" | "up" | "down";
type Status = "loading" | "error" | "ok";

export interface ViewCard {
  key: string;
  /** null while the card is being added and has no id yet */
  id: number | null;
  title: string;
  done: number;
  total: number;
}
export interface ViewColumn {
  status: Status;
  error: string;
  cards: ViewCard[];
}
export interface ViewItem {
  key: string;
  id: number | null;
  text: string;
  done: boolean;
}
export interface BoardView {
  cols: Record<Column, ViewColumn>;
  moveError: string | null;
  addError: string | null;
  archiveError: string | null;
  selected: { id: number; title: string; col: Column } | null;
  checklist: { status: Status; error: string; items: ViewItem[]; done: number; total: number } | null;
  renameError: string | null;
  itemError: string | null;
}

interface ColBase {
  status: Status;
  error: string;
  cards: Card[];
  /** sequence number of the fetch these cards came from */
  seq: number;
}

/**
 * Optimistic writes are kept as an overlay on top of what the server last said. A write stays in the overlay while
 * it is in flight, and after the server accepts it until a fetch asked after the acceptance has landed for every
 * column it touched. A declined write simply leaves the overlay, so only its own effect is undone, whatever else
 * happened in the meantime.
 */
type BoardOp = { opId: number; cols: Column[]; confirmedAt: number | null } & (
  | { kind: "move"; id: number; to: Column; index: number }
  | { kind: "rename"; id: number; title: string }
  | { kind: "archive"; id: number }
  | { kind: "add"; title: string; realId: number | null }
);

type ItemOp = {
  opId: number;
  cardId: number;
  confirmedAt: number | null;
  /** still applied to the checklist */
  inList: boolean;
  /** still applied to the card's count on the board */
  inBoard: boolean;
} & (
  | { kind: "toggle"; itemId: number; to: boolean; origin: boolean }
  | { kind: "add"; text: string; real: Item | null }
);

interface ListBase {
  cardId: number;
  status: Status;
  error: string;
  items: Item[];
  seq: number;
}

const freshCol = (): ColBase => ({ status: "loading", error: "", cards: [], seq: 0 });

export class BoardStore extends Store<BoardView> {
  private tick = 0;
  private nextOp = 1;
  private started = false;
  private base: Record<Column, ColBase> = { todo: freshCol(), doing: freshCol(), done: freshCol() };
  private latestColFetch: Record<Column, number> = { todo: 0, doing: 0, done: 0 };
  private ops: BoardOp[] = [];
  private itemOps: ItemOp[] = [];
  private writes = 0;
  private dirtyCols = new Set<Column>();
  private dirtyLists = new Set<number>();
  private selectedId: number | null = null;
  private list: ListBase | null = null;
  private latestListFetch = 0;
  private moveError: string | null = null;
  private addError: string | null = null;
  private archiveError: string | null = null;
  private renameError: { cardId: number; text: string } | null = null;
  private itemError: { cardId: number; text: string } | null = null;

  start(): void {
    this.disposed = false;
    if (this.started) return;
    this.started = true;
    for (const c of COLS) this.loadCol(c, false);
  }

  // ---- reads ---------------------------------------------------------------------------------------------------

  private loadCol(c: Column, background: boolean): void {
    const seq = ++this.tick;
    this.latestColFetch[c] = seq;
    if (!background) this.base[c] = { status: "loading", error: "", cards: [], seq: this.base[c].seq };
    api.fetchCards(c).then(
      cards => {
        if (this.latestColFetch[c] !== seq) return;
        this.base[c] = { status: "ok", error: "", cards, seq };
        this.prune();
        this.emit();
      },
      (e: unknown) => {
        if (this.latestColFetch[c] !== seq) return;
        // A background refresh that fails keeps what is on screen; the overlay still holds the accepted writes.
        if (background && this.base[c].status === "ok") return;
        this.base[c] = { status: "error", error: errorMessage(e), cards: [], seq: this.base[c].seq };
        this.emit();
      },
    );
  }

  private loadList(background: boolean): void {
    const cardId = this.selectedId;
    if (cardId === null) return;
    const seq = ++this.tick;
    this.latestListFetch = seq;
    if (!background || !this.list || this.list.cardId !== cardId) {
      this.list = { cardId, status: "loading", error: "", items: [], seq: 0 };
    }
    const current = () => this.latestListFetch === seq && this.list !== null && this.list.cardId === cardId;
    api.fetchChecklist(cardId).then(
      items => {
        if (!current()) return;
        this.list = { cardId, status: "ok", error: "", items, seq };
        this.prune();
        this.emit();
      },
      (e: unknown) => {
        if (!current()) return;
        if (background && this.list?.status === "ok") return;
        this.list = { cardId, status: "error", error: errorMessage(e), items: [], seq: 0 };
        this.emit();
      },
    );
  }

  retry(c: Column): void {
    if (this.base[c].status !== "error") return;
    this.loadCol(c, false);
    this.emit();
  }

  // ---- write plumbing ------------------------------------------------------------------------------------------

  private run<T>(p: Promise<T>, ok: (v: T) => void, fail: (message: string) => void): void {
    this.writes++;
    p.then(
      v => {
        this.writes--;
        ok(v);
        this.settled();
      },
      (e: unknown) => {
        this.writes--;
        fail(errorMessage(e));
        this.settled();
      },
    );
  }

  /** Once no write is out any more, ask the server again for what the writes touched (others share the board). */
  private settled(): void {
    if (this.writes === 0 && !this.disposed) {
      const cols = [...this.dirtyCols];
      this.dirtyCols.clear();
      for (const c of cols) if (this.base[c].status === "ok") this.loadCol(c, true);
      const lists = this.dirtyLists;
      this.dirtyLists = new Set();
      if (this.list && this.list.status === "ok" && lists.has(this.list.cardId)) this.loadList(true);
    }
    this.prune();
    this.emit();
  }

  private prune(): void {
    this.ops = this.ops.filter(
      op => op.confirmedAt === null || op.cols.some(c => this.base[c].seq < (op.confirmedAt as number)),
    );
    const owner = this.owners();
    for (const op of this.itemOps) {
      if (op.confirmedAt === null) continue;
      if (op.inList && this.list && this.list.cardId === op.cardId && this.list.seq > op.confirmedAt) op.inList = false;
      if (op.inBoard) {
        const col = owner.get(op.cardId);
        const refreshed = col
          ? this.base[col].seq > op.confirmedAt
          : COLS.every(c => this.base[c].seq > (op.confirmedAt as number));
        if (refreshed) op.inBoard = false;
      }
    }
    this.itemOps = this.itemOps.filter(op => op.inList || op.inBoard);
  }

  private remove(opId: number): void {
    this.ops = this.ops.filter(o => o.opId !== opId);
    this.itemOps = this.itemOps.filter(o => o.opId !== opId);
  }

  /** where each card is according to the server (the newest fetch wins if two columns disagree) */
  private owners(): Map<number, Column> {
    const owner = new Map<number, Column>();
    for (const c of COLS) {
      if (this.base[c].status !== "ok") continue;
      for (const card of this.base[c].cards) {
        const prev = owner.get(card.id);
        if (!prev || this.base[c].seq > this.base[prev].seq) owner.set(card.id, c);
      }
    }
    return owner;
  }

  /** the card's column and position as currently shown */
  private locate(id: number): { col: Column; index: number } | null {
    const cols = this.getSnapshot().cols;
    for (const col of COLS) {
      if (cols[col].status !== "ok") continue;
      const index = cols[col].cards.findIndex(c => c.id === id);
      if (index >= 0) return { col, index };
    }
    return null;
  }

  // ---- board writes --------------------------------------------------------------------------------------------

  canMove(id: number, dir: Dir): boolean {
    return this.moveTarget(id, dir) !== null;
  }

  private moveTarget(id: number, dir: Dir): { from: Column; to: Column; index: number } | null {
    const loc = this.locate(id);
    if (!loc) return null;
    const cols = this.getSnapshot().cols;
    const real = (c: Column) => cols[c].cards.filter(x => x.id !== null).length;
    const ci = COLS.indexOf(loc.col);
    if (dir === "left" || dir === "right") {
      const to = COLS[ci + (dir === "left" ? -1 : 1)];
      if (!to || cols[to].status !== "ok") return null;
      if (to === "doing" && cols.doing.cards.length >= WIP_LIMIT) return null;
      return { from: loc.col, to, index: real(to) };
    }
    if (dir === "up") return loc.index > 0 ? { from: loc.col, to: loc.col, index: loc.index - 1 } : null;
    return loc.index < real(loc.col) - 1 ? { from: loc.col, to: loc.col, index: loc.index + 1 } : null;
  }

  move(id: number, dir: Dir): void {
    const target = this.moveTarget(id, dir);
    if (!target) return;
    const { from, to, index } = target;
    this.moveError = null;
    const op: BoardOp = {
      opId: this.nextOp++,
      kind: "move",
      id,
      to,
      index,
      cols: from === to ? [to] : [from, to],
      confirmedAt: null,
    };
    this.ops.push(op);
    this.emit();
    this.run(
      api.moveCard(id, to, index),
      () => {
        op.confirmedAt = ++this.tick;
        for (const c of op.cols) this.dirtyCols.add(c);
      },
      m => {
        this.remove(op.opId);
        this.moveError = m;
        for (const c of op.cols) this.dirtyCols.add(c);
      },
    );
  }

  addCard(title: string): void {
    if (this.base.todo.status !== "ok") return;
    this.addError = null;
    const op: BoardOp = { opId: this.nextOp++, kind: "add", title, realId: null, cols: ["todo"], confirmedAt: null };
    this.ops.push(op);
    this.emit();
    this.run(
      api.addCard("todo", title),
      r => {
        op.realId = r.id;
        op.title = r.title;
        op.confirmedAt = ++this.tick;
        this.dirtyCols.add("todo");
      },
      m => {
        this.remove(op.opId);
        this.addError = m;
        this.dirtyCols.add("todo");
      },
    );
  }

  rename(title: string): void {
    const id = this.selectedId;
    if (id === null) return;
    const loc = this.locate(id);
    if (!loc) return;
    this.renameError = null;
    const op: BoardOp = { opId: this.nextOp++, kind: "rename", id, title, cols: [loc.col], confirmedAt: null };
    this.ops.push(op);
    this.emit();
    const touched = () => {
      const now = this.locate(id);
      if (now) op.cols = [now.col];
      for (const c of op.cols) this.dirtyCols.add(c);
    };
    this.run(
      api.renameCard(id, title),
      () => {
        touched();
        op.confirmedAt = ++this.tick;
      },
      m => {
        touched();
        this.remove(op.opId);
        this.renameError = { cardId: id, text: m };
      },
    );
  }

  archive(): void {
    const id = this.selectedId;
    if (id === null) return;
    const loc = this.locate(id);
    if (!loc) return;
    this.archiveError = null;
    this.clearSelection();
    const op: BoardOp = { opId: this.nextOp++, kind: "archive", id, cols: [loc.col], confirmedAt: null };
    this.ops.push(op);
    this.emit();
    this.run(
      api.archiveCard(id),
      () => {
        op.confirmedAt = ++this.tick;
        this.dirtyCols.add(loc.col);
      },
      m => {
        this.remove(op.opId);
        this.archiveError = m;
        this.dirtyCols.add(loc.col);
      },
    );
  }

  // ---- selection and checklist ---------------------------------------------------------------------------------

  private clearSelection(): void {
    this.selectedId = null;
    this.list = null;
    this.renameError = null;
    this.itemError = null;
  }

  select(id: number): void {
    if (id === this.selectedId || !this.locate(id)) return;
    this.clearSelection();
    this.selectedId = id;
    // The checklist is asked again now, after every accepted write, so it already holds them.
    for (const op of this.itemOps) if (op.confirmedAt !== null) op.inList = false;
    this.itemOps = this.itemOps.filter(op => op.inList || op.inBoard);
    this.loadList(false);
    this.emit();
  }

  /** the item's done as the server has it, as far as we know: what it last said plus accepted toggles */
  private serverDone(cardId: number, itemId: number): boolean {
    let done = false;
    const inBase = this.list && this.list.cardId === cardId ? this.list.items.find(i => i.id === itemId) : undefined;
    if (inBase) done = inBase.done;
    for (const op of this.itemOps) {
      if (op.cardId !== cardId || !op.inList || op.confirmedAt === null) continue;
      if (op.kind === "add" && !inBase && op.real?.id === itemId) done = op.real.done;
      if (op.kind === "toggle" && op.itemId === itemId) done = op.to;
    }
    return done;
  }

  private itemTouched(cardId: number): void {
    this.dirtyLists.add(cardId);
    const loc = this.locate(cardId);
    if (loc) this.dirtyCols.add(loc.col);
  }

  toggle(itemId: number): void {
    const cardId = this.selectedId;
    const item = this.getSnapshot().checklist?.items.find(i => i.id === itemId);
    if (cardId === null || !item) return;
    this.itemError = null;
    const op: ItemOp = {
      opId: this.nextOp++,
      kind: "toggle",
      cardId,
      itemId,
      to: !item.done,
      origin: this.serverDone(cardId, itemId),
      confirmedAt: null,
      inList: true,
      inBoard: true,
    };
    this.itemOps.push(op);
    this.emit();
    this.run(
      api.toggleItem(cardId, itemId, op.to),
      () => {
        op.confirmedAt = ++this.tick;
        this.itemTouched(cardId);
      },
      m => {
        this.remove(op.opId);
        this.itemError = { cardId, text: m };
        this.itemTouched(cardId);
      },
    );
  }

  addItem(text: string): void {
    const cardId = this.selectedId;
    if (cardId === null || this.list?.status !== "ok") return;
    this.itemError = null;
    const op: ItemOp = {
      opId: this.nextOp++,
      kind: "add",
      cardId,
      text,
      real: null,
      confirmedAt: null,
      inList: true,
      inBoard: true,
    };
    this.itemOps.push(op);
    this.emit();
    this.run(
      api.addItem(cardId, text),
      r => {
        op.real = r;
        op.confirmedAt = ++this.tick;
        this.itemTouched(cardId);
      },
      m => {
        this.remove(op.opId);
        this.itemError = { cardId, text: m };
        this.itemTouched(cardId);
      },
    );
  }

  // ---- the view ------------------------------------------------------------------------------------------------

  private composeCols(): Record<Column, ViewCard[]> {
    const owner = this.owners();
    const cols = {} as Record<Column, ViewCard[]>;
    for (const c of COLS) {
      cols[c] = this.base[c].cards
        .filter(card => owner.get(card.id) === c)
        .map(card => ({ key: `c${card.id}`, id: card.id, title: card.title, done: card.done, total: card.total }));
    }
    const find = (id: number): { col: Column; index: number } | null => {
      for (const col of COLS) {
        const index = cols[col].findIndex(x => x.id === id);
        if (index >= 0) return { col, index };
      }
      return null;
    };
    const placeholders: ViewCard[] = [];
    for (const op of this.ops) {
      if (op.kind === "add") {
        if (op.realId === null) {
          placeholders.push({ key: `a${op.opId}`, id: null, title: op.title, done: 0, total: 0 });
        } else if (!find(op.realId)) {
          cols.todo.push({ key: `c${op.realId}`, id: op.realId, title: op.title, done: 0, total: 0 });
        }
        continue;
      }
      const loc = find(op.id);
      if (!loc) continue;
      if (op.kind === "rename") {
        cols[loc.col][loc.index] = { ...cols[loc.col][loc.index], title: op.title };
      } else if (op.kind === "archive") {
        cols[loc.col].splice(loc.index, 1);
      } else {
        const [card] = cols[loc.col].splice(loc.index, 1);
        cols[op.to].splice(Math.min(op.index, cols[op.to].length), 0, card);
      }
    }
    // checklist writes on the board's counts
    const deltas = new Map<number, { done: number; total: number }>();
    const toggles = new Map<string, Extract<ItemOp, { kind: "toggle" }>[]>();
    const delta = (cardId: number) => {
      let d = deltas.get(cardId);
      if (!d) deltas.set(cardId, (d = { done: 0, total: 0 }));
      return d;
    };
    for (const op of this.itemOps) {
      if (!op.inBoard) continue;
      if (op.kind === "add") delta(op.cardId).total += 1;
      else {
        const k = `${op.cardId}:${op.itemId}`;
        const list = toggles.get(k) ?? [];
        list.push(op);
        toggles.set(k, list);
      }
    }
    for (const list of toggles.values()) {
      const first = list[0];
      const last = list[list.length - 1];
      delta(first.cardId).done += Number(last.to) - Number(first.origin);
    }
    for (const [cardId, d] of deltas) {
      const loc = find(cardId);
      if (!loc) continue;
      const card = cols[loc.col][loc.index];
      cols[loc.col][loc.index] = { ...card, done: card.done + d.done, total: card.total + d.total };
    }
    cols.todo.push(...placeholders);
    return cols;
  }

  protected build(): BoardView {
    const composed = this.composeCols();
    const cols = {} as Record<Column, ViewColumn>;
    for (const c of COLS) {
      const b = this.base[c];
      cols[c] = { status: b.status, error: b.error, cards: b.status === "ok" ? composed[c] : [] };
    }
    let selected: BoardView["selected"] = null;
    if (this.selectedId !== null) {
      for (const c of COLS) {
        const card = cols[c].cards.find(x => x.id === this.selectedId);
        if (card && card.id !== null) selected = { id: card.id, title: card.title, col: c };
      }
      // the card left the board (someone else archived it): nothing is selected any more
      if (!selected) this.clearSelection();
    }
    let checklist: BoardView["checklist"] = null;
    if (selected && this.list && this.list.cardId === selected.id) {
      const items: ViewItem[] =
        this.list.status === "ok"
          ? this.list.items.map(i => ({ key: `i${i.id}`, id: i.id, text: i.text, done: i.done }))
          : [];
      if (this.list.status === "ok") {
        for (const op of this.itemOps) {
          if (op.cardId !== selected.id || !op.inList) continue;
          if (op.kind === "toggle") {
            const at = items.findIndex(i => i.id === op.itemId);
            if (at >= 0) items[at] = { ...items[at], done: op.to };
          } else if (op.real === null) {
            items.push({ key: `p${op.opId}`, id: null, text: op.text, done: false });
          } else if (!items.some(i => i.id === op.real?.id)) {
            items.push({ key: `i${op.real.id}`, id: op.real.id, text: op.real.text, done: op.real.done });
          }
        }
      }
      checklist = {
        status: this.list.status,
        error: this.list.error,
        items,
        done: items.filter(i => i.done).length,
        total: items.length,
      };
    }
    const sid = selected?.id;
    return {
      cols,
      moveError: this.moveError,
      addError: this.addError,
      archiveError: this.archiveError,
      selected,
      checklist,
      renameError: this.renameError && this.renameError.cardId === sid ? this.renameError.text : null,
      itemError: this.itemError && this.itemError.cardId === sid ? this.itemError.text : null,
    };
  }
}
