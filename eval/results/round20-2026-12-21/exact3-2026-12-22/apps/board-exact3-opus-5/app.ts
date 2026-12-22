import * as api from './src/api.js';

// The sprint board's client state lives here. Each page keeps what the server last said
// (its base) and the writes still in flight (its ops); what the screen shows is the base with
// the ops applied in order. An answer settles only its own op: an accepted write folds into the
// base, a declined one is dropped, so other writes still in flight keep showing.
// Each page publishes its view to Contract through a stream.

type Col = "todo" | "doing" | "done";
const COLS: Col[] = ["todo", "doing", "done"];
const NAMES: Record<Col, string> = { todo: "To do", doing: "Doing", done: "Done" };
const WIP_LIMIT = 3;

type Card = { id: number; title: string; done: number; total: number };
type Item = { id: number; text: string; done: boolean };
type Archived = { id: number; title: string };

type Op =
  | { kind: "move"; seq: number; id: number; col: Col; index: number }
  | { kind: "rename"; seq: number; id: number; title: string }
  | { kind: "archive"; seq: number; id: number }
  | { kind: "add"; seq: number; title: string }
  | { kind: "toggle"; seq: number; cardId: number; itemId: number; done: boolean }
  | { kind: "addItem"; seq: number; cardId: number; text: string };

type CardRow = {
  key: string; id: number; label: string; adding: boolean;
  hasLeft: boolean; hasRight: boolean; hasUp: boolean; hasDown: boolean;
  leftOff: boolean; rightOff: boolean;
};
type ColumnView = { key: string; heading: string; status: string; error: string; cards: CardRow[] };
type ItemRow = { key: string; itemId: number; label: string; adding: boolean };
type BoardView = {
  columns: ColumnView[];
  moveError: string; addError: string; archiveError: string;
  hasSelection: boolean; selectedId: number; detailTitle: string; detailColumn: string;
  renameError: string; itemError: string;
  checklistStatus: string; checklistError: string; items: ItemRow[]; progress: string;
};
type ArchRow = { key: string; id: number; label: string };
type ArchiveView = { status: string; error: string; rows: ArchRow[]; restoreError: string };

function messageOf(e: unknown): string {
  if (e && typeof e === "object" && typeof (e as { message?: unknown }).message === "string") return (e as { message: string }).message;
  return String(e);
}
const isCol = (c: string): c is Col => c === "todo" || c === "doing" || c === "done";
const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const str = (v: unknown, d = "") => (typeof v === "string" ? v : d);

function cleanCards(list: unknown): Card[] {
  if (!Array.isArray(list)) throw new Error("bad reply");
  const seen = new Set<number>();
  const out: Card[] = [];
  for (const c of list) {
    if (!c || typeof c !== "object") continue;
    const id = num((c as Card).id, NaN);
    if (!Number.isFinite(id) || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, title: str((c as Card).title), done: num((c as Card).done), total: num((c as Card).total) });
  }
  return out;
}
function cleanItems(list: unknown): Item[] {
  if (!Array.isArray(list)) throw new Error("bad reply");
  const out: Item[] = [];
  for (const i of list) {
    if (!i || typeof i !== "object") continue;
    const id = num((i as Item).id, NaN);
    if (!Number.isFinite(id) || out.some(x => x.id === id)) continue;
    out.push({ id, text: str((i as Item).text), done: (i as Item).done === true });
  }
  return out;
}

type Listener = (v: unknown) => void;
function streamOf<T>(page: { listeners: Set<Listener>; view(): T }): ReadableStream<T> {
  let fn: Listener | null = null;
  return new ReadableStream<T>({
    start(controller) {
      fn = v => { try { controller.enqueue(v as T); } catch { /* closed */ } };
      page.listeners.add(fn);
      fn(page.view());
    },
    cancel() { if (fn) page.listeners.delete(fn); },
  });
}

// ---------------------------------------------------------------- the board page

type ColState = { status: "loading" | "error" | "ok"; error: string; cards: Card[]; req: number };
type ChecklistState = { status: "idle" | "loading" | "error" | "ok"; error: string; req: number };
type Shown = Record<Col, Card[]>;

class BoardPage {
  cols: Record<Col, ColState> = {
    todo: { status: "loading", error: "", cards: [], req: 0 },
    doing: { status: "loading", error: "", cards: [], req: 0 },
    done: { status: "loading", error: "", cards: [], req: 0 },
  };
  ops: Op[] = [];
  lists = new Map<number, Item[]>();
  selected: number | null = null;
  checklist: ChecklistState = { status: "idle", error: "", req: 0 };
  moveError = ""; addError = ""; archiveError = ""; renameError = ""; itemError = "";
  seq = 0;
  listeners = new Set<Listener>();
  gen: number;

  constructor(gen: number) {
    this.gen = gen;
  }
  start() {
    for (const c of COLS) this.load(c);
  }
  alive() { return board === this; }
  emit() {
    if (!this.alive()) return;
    const v = this.view();
    for (const l of this.listeners) l(v);
  }
  drop(op: Op) { this.ops = this.ops.filter(o => o !== op); }

  load(col: Col) {
    const st = this.cols[col];
    const req = ++this.seq;
    st.status = "loading"; st.error = ""; st.cards = []; st.req = req;
    api.fetchCards(col).then(
      cards => {
        if (!this.alive() || st.req !== req) return;
        try { st.cards = cleanCards(cards); st.status = "ok"; }
        catch (e) { st.status = "error"; st.error = messageOf(e); }
        this.emit();
      },
      e => {
        if (!this.alive() || st.req !== req) return;
        st.status = "error"; st.error = messageOf(e); st.cards = [];
        this.emit();
      },
    );
  }

  ok(col: Col) { return this.cols[col].status === "ok"; }

  // the base: what the server last said, located
  findBase(id: number): { col: Col; index: number; card: Card } | null {
    for (const c of COLS) {
      if (!this.ok(c)) continue;
      const index = this.cols[c].cards.findIndex(x => x.id === id);
      if (index >= 0) return { col: c, index, card: this.cols[c].cards[index] };
    }
    return null;
  }

  itemsView(cardId: number, base: Item[]): (Item & { adding: boolean; key: string })[] {
    const items = base.map(i => ({ ...i, adding: false, key: `i${i.id}` }));
    for (const op of this.ops) {
      if (op.kind === "toggle" && op.cardId === cardId) {
        const it = items.find(i => i.id === op.itemId && !i.adding);
        if (it) it.done = op.done;
      } else if (op.kind === "addItem" && op.cardId === cardId) {
        items.push({ id: -1, text: op.text, done: false, adding: true, key: `n${op.seq}` });
      }
    }
    return items;
  }

  // the board as shown: the base with the writes in flight applied in order
  shown(): { cols: Shown; adds: { seq: number; title: string }[] } {
    const cols: Shown = { todo: [], doing: [], done: [] };
    for (const c of COLS) if (this.ok(c)) cols[c] = this.cols[c].cards.map(x => ({ ...x }));
    const find = (id: number) => {
      for (const c of COLS) {
        const i = cols[c].findIndex(x => x.id === id);
        if (i >= 0) return { col: c, index: i };
      }
      return null;
    };
    const adds: { seq: number; title: string }[] = [];
    for (const op of this.ops) {
      if (op.kind === "move") {
        const at = find(op.id);
        if (!at || !this.ok(op.col)) continue;
        const [card] = cols[at.col].splice(at.index, 1);
        const target = cols[op.col];
        target.splice(Math.max(0, Math.min(op.index, target.length)), 0, card);
      } else if (op.kind === "rename") {
        const at = find(op.id);
        if (at) cols[at.col][at.index].title = op.title;
      } else if (op.kind === "archive") {
        const at = find(op.id);
        if (at) cols[at.col].splice(at.index, 1);
      } else if (op.kind === "add") {
        adds.push({ seq: op.seq, title: op.title });
      }
    }
    // checklist writes in flight move the card's counts with them
    for (const c of COLS) for (const card of cols[c]) {
      const base = this.lists.get(card.id);
      if (!base) continue;
      const view = this.itemsView(card.id, base);
      card.done += view.filter(i => i.done).length - base.filter(i => i.done).length;
      card.total += view.length - base.length;
    }
    return { cols, adds: this.ok("todo") ? adds : [] };
  }

  view(): BoardView {
    const { cols, adds } = this.shown();
    const doingFull = cols.doing.length >= WIP_LIMIT;
    const blocked = (target: Col) => !this.ok(target) || (target === "doing" && doingFull);
    const columns: ColumnView[] = COLS.map((c, ci) => {
      const st = this.cols[c];
      const list = cols[c];
      const cards: CardRow[] = list.map((card, i) => ({
        key: `c${card.id}`,
        id: card.id,
        label: `#${card.id} ${card.title} · ${card.done}/${card.total}`,
        adding: false,
        hasLeft: ci > 0,
        hasRight: ci < COLS.length - 1,
        hasUp: i > 0,
        hasDown: i < list.length - 1,
        leftOff: ci > 0 ? blocked(COLS[ci - 1]) : true,
        rightOff: ci < COLS.length - 1 ? blocked(COLS[ci + 1]) : true,
      }));
      if (c === "todo") for (const a of adds) cards.push({
        key: `a${a.seq}`, id: -1, label: `${a.title} (adding…)`, adding: true,
        hasLeft: false, hasRight: false, hasUp: false, hasDown: false, leftOff: true, rightOff: true,
      });
      return {
        key: c,
        heading: st.status === "ok" ? `${NAMES[c]} (${cards.length})` : NAMES[c],
        status: st.status,
        error: st.status === "error" ? `error: ${st.error}` : "",
        cards,
      };
    });

    let hasSelection = false, detailTitle = "", detailColumn = "", selectedId = -1;
    let checklistStatus = "idle", checklistError = "", progress = "";
    let items: ItemRow[] = [];
    if (this.selected !== null) {
      for (const c of COLS) {
        const card = cols[c].find(x => x.id === this.selected);
        if (card) {
          hasSelection = true; selectedId = card.id;
          detailTitle = `#${card.id} ${card.title}`;
          detailColumn = `in ${NAMES[c]}`;
        }
      }
      if (hasSelection) {
        checklistStatus = this.checklist.status;
        if (this.checklist.status === "error") checklistError = `checklist error: ${this.checklist.error}`;
        const base = this.lists.get(selectedId);
        if (this.checklist.status === "ok" && base) {
          const view = this.itemsView(selectedId, base);
          items = view.map(i => ({
            key: i.key, itemId: i.id, adding: i.adding,
            label: `${i.done ? "[x]" : "[ ]"} ${i.text}${i.adding ? " (adding…)" : ""}`,
          }));
          progress = `${view.filter(i => i.done).length}/${view.length} done`;
        }
      }
    }
    return {
      columns,
      moveError: this.moveError, addError: this.addError, archiveError: this.archiveError,
      hasSelection, selectedId, detailTitle, detailColumn,
      renameError: hasSelection ? this.renameError : "",
      itemError: hasSelection ? this.itemError : "",
      checklistStatus, checklistError, items, progress,
    };
  }

  // ------------------------------------------------------------ writes

  move(id: number, dir: string) {
    const { cols } = this.shown();
    let from: Col | null = null, index = -1;
    for (const c of COLS) {
      const i = cols[c].findIndex(x => x.id === id);
      if (i >= 0) { from = c; index = i; }
    }
    if (from === null) return;
    const ci = COLS.indexOf(from);
    let col: Col = from, to = index;
    if (dir === "left" || dir === "right") {
      const ti = dir === "left" ? ci - 1 : ci + 1;
      if (ti < 0 || ti >= COLS.length) return;
      col = COLS[ti];
      if (!this.ok(col)) return;
      if (col === "doing" && cols.doing.length >= WIP_LIMIT) return;
      to = cols[col].length;
    } else if (dir === "up") {
      if (index <= 0) return;
      to = index - 1;
    } else if (dir === "down") {
      if (index >= cols[from].length - 1) return;
      to = index + 1;
    } else return;
    const op: Op = { kind: "move", seq: ++this.seq, id, col, index: to };
    this.moveError = "";
    this.ops.push(op);
    this.emit();
    api.moveCard(id, col, to).then(
      () => {
        if (!this.alive()) return;
        this.drop(op);
        const at = this.findBase(id);
        if (at && this.ok(col)) {
          this.cols[at.col].cards.splice(at.index, 1);
          const target = this.cols[col].cards;
          target.splice(Math.max(0, Math.min(to, target.length)), 0, at.card);
        }
        this.emit();
      },
      e => {
        if (!this.alive()) return;
        this.drop(op);
        this.moveError = `move error: ${messageOf(e)}`;
        this.emit();
      },
    );
  }

  add(title: string) {
    const t = title.trim();
    if (!t) return;
    const op: Op = { kind: "add", seq: ++this.seq, title: t };
    this.addError = "";
    this.ops.push(op);
    this.emit();
    api.addCard("todo", t).then(
      r => {
        if (!this.alive()) return;
        this.drop(op);
        const id = num(r && r.id, NaN);
        if (Number.isFinite(id) && this.ok("todo") && !this.findBase(id)) {
          this.cols.todo.cards.push({ id, title: str(r.title, t), done: 0, total: 0 });
        }
        this.emit();
      },
      e => {
        if (!this.alive()) return;
        this.drop(op);
        this.addError = `add error: ${messageOf(e)}`;
        this.emit();
      },
    );
  }

  select(id: number) {
    if (id < 0 || id === this.selected) return;
    const { cols } = this.shown();
    if (!COLS.some(c => cols[c].some(x => x.id === id))) return;
    this.selected = id;
    this.renameError = ""; this.itemError = "";
    this.loadChecklist(id);
    this.emit();
  }

  loadChecklist(id: number) {
    const req = ++this.seq;
    this.checklist = { status: "loading", error: "", req };
    api.fetchChecklist(id).then(
      items => {
        if (!this.alive() || this.checklist.req !== req || this.selected !== id) return;
        try { this.lists.set(id, cleanItems(items)); this.checklist = { status: "ok", error: "", req }; }
        catch (e) { this.checklist = { status: "error", error: messageOf(e), req }; }
        this.emit();
      },
      e => {
        if (!this.alive() || this.checklist.req !== req || this.selected !== id) return;
        this.checklist = { status: "error", error: messageOf(e), req };
        this.emit();
      },
    );
  }

  rename(title: string) {
    const id = this.selected;
    const t = title.trim();
    if (id === null || !t) return;
    const op: Op = { kind: "rename", seq: ++this.seq, id, title: t };
    this.renameError = "";
    this.ops.push(op);
    this.emit();
    api.renameCard(id, t).then(
      r => {
        if (!this.alive()) return;
        this.drop(op);
        const at = this.findBase(id);
        if (at) at.card.title = str(r && r.title, t);
        this.emit();
      },
      e => {
        if (!this.alive()) return;
        this.drop(op);
        if (this.selected === id) this.renameError = `rename error: ${messageOf(e)}`;
        this.emit();
      },
    );
  }

  archive() {
    const id = this.selected;
    if (id === null) return;
    this.selected = null;
    this.checklist = { status: "idle", error: "", req: ++this.seq };
    this.renameError = ""; this.itemError = "";
    const op: Op = { kind: "archive", seq: ++this.seq, id };
    this.archiveError = "";
    this.ops.push(op);
    this.emit();
    api.archiveCard(id).then(
      () => {
        if (!this.alive()) return;
        this.drop(op);
        const at = this.findBase(id);
        if (at) this.cols[at.col].cards.splice(at.index, 1);
        this.emit();
      },
      e => {
        if (!this.alive()) return;
        this.drop(op);
        this.archiveError = `archive error: ${messageOf(e)}`;
        this.emit();
      },
    );
  }

  toggle(itemId: number) {
    const cardId = this.selected;
    if (cardId === null || this.checklist.status !== "ok") return;
    const base = this.lists.get(cardId);
    if (!base) return;
    const item = this.itemsView(cardId, base).find(i => i.id === itemId && !i.adding);
    if (!item) return;
    const done = !item.done;
    const op: Op = { kind: "toggle", seq: ++this.seq, cardId, itemId, done };
    this.itemError = "";
    this.ops.push(op);
    this.emit();
    api.toggleItem(cardId, itemId, done).then(
      r => {
        if (!this.alive()) return;
        this.drop(op);
        const now = r && typeof r.done === "boolean" ? r.done : done;
        const list = this.lists.get(cardId);
        const it = list && list.find(i => i.id === itemId);
        if (it && it.done !== now) {
          it.done = now;
          const at = this.findBase(cardId);
          if (at) at.card.done += now ? 1 : -1;
        }
        this.emit();
      },
      e => {
        if (!this.alive()) return;
        this.drop(op);
        if (this.selected === cardId) this.itemError = `item error: ${messageOf(e)}`;
        this.emit();
      },
    );
  }

  addItem(text: string) {
    const cardId = this.selected;
    const t = text.trim();
    if (cardId === null || !t || this.checklist.status !== "ok" || !this.lists.get(cardId)) return;
    const op: Op = { kind: "addItem", seq: ++this.seq, cardId, text: t };
    this.itemError = "";
    this.ops.push(op);
    this.emit();
    api.addItem(cardId, t).then(
      r => {
        if (!this.alive()) return;
        this.drop(op);
        const id = num(r && r.id, NaN);
        const list = this.lists.get(cardId);
        if (Number.isFinite(id) && !(list && list.some(i => i.id === id))) {
          const item: Item = { id, text: str(r.text, t), done: r.done === true };
          if (list) list.push(item);
          const at = this.findBase(cardId);
          if (at) { at.card.total += 1; if (item.done) at.card.done += 1; }
        }
        this.emit();
      },
      e => {
        if (!this.alive()) return;
        this.drop(op);
        if (this.selected === cardId) this.itemError = `item error: ${messageOf(e)}`;
        this.emit();
      },
    );
  }

  retry(col: Col) {
    if (this.cols[col].status !== "error") return;
    this.load(col);
    this.emit();
  }
}

// ---------------------------------------------------------------- the archive page

class ArchivePage {
  status: "loading" | "error" | "ok" = "loading";
  error = "";
  rows: Archived[] = [];
  restoring: number[] = [];
  restoreError = "";
  listeners = new Set<Listener>();
  gen: number;

  constructor(gen: number) {
    this.gen = gen;
  }
  start() {
    api.fetchArchived().then(
      list => {
        if (!this.alive()) return;
        try {
          if (!Array.isArray(list)) throw new Error("bad reply");
          const seen = new Set<number>();
          this.rows = [];
          for (const a of list) {
            const id = num(a && a.id, NaN);
            if (!Number.isFinite(id) || seen.has(id)) continue;
            seen.add(id);
            this.rows.push({ id, title: str(a.title) });
          }
          this.status = "ok";
        } catch (e) { this.status = "error"; this.error = messageOf(e); }
        this.emit();
      },
      e => {
        if (!this.alive()) return;
        this.status = "error"; this.error = messageOf(e);
        this.emit();
      },
    );
  }
  alive() { return archivePage === this; }
  emit() {
    if (!this.alive()) return;
    const v = this.view();
    for (const l of this.listeners) l(v);
  }
  view(): ArchiveView {
    return {
      status: this.status,
      error: this.status === "error" ? `archive error: ${this.error}` : "",
      rows: this.status === "ok"
        ? this.rows.filter(r => !this.restoring.includes(r.id)).map(r => ({ key: `r${r.id}`, id: r.id, label: `#${r.id} ${r.title}` }))
        : [],
      restoreError: this.restoreError,
    };
  }
  restore(id: number) {
    if (this.status !== "ok" || this.restoring.includes(id) || !this.rows.some(r => r.id === id)) return;
    this.restoreError = "";
    this.restoring.push(id);
    this.emit();
    api.restoreCard(id).then(
      () => {
        if (!this.alive()) return;
        this.restoring = this.restoring.filter(x => x !== id);
        this.rows = this.rows.filter(r => r.id !== id);
        this.emit();
      },
      e => {
        if (!this.alive()) return;
        this.restoring = this.restoring.filter(x => x !== id);
        this.restoreError = `restore error: ${messageOf(e)}`;
        this.emit();
      },
    );
  }
}

let board: BoardPage | null = null;
let archivePage: ArchivePage | null = null;

// ---------------------------------------------------------------- sources Contract calls

/** The board page's view, as a stream; a new `gen` opens the page afresh. */
// Contract reads the stream's latest reply; the declared type is the reply's.
export function boardView(gen: number): BoardView {
  if (!board || board.gen !== gen) {
    archivePage = null;
    board = new BoardPage(gen);
    board.start();
  }
  return streamOf(board) as unknown as BoardView;
}

/** The archive page's view, as a stream; a new `gen` opens the page afresh. */
export function archiveView(gen: number): ArchiveView {
  if (!archivePage || archivePage.gen !== gen) {
    board = null;
    archivePage = new ArchivePage(gen);
    archivePage.start();
  }
  return streamOf(archivePage) as unknown as ArchiveView;
}

export function doMove(id: number, dir: string): boolean { board?.move(id, dir); return true; }
export function doAddCard(title: string): boolean { board?.add(title); return true; }
export function doSelect(id: number): boolean { board?.select(id); return true; }
export function doRename(title: string): boolean { board?.rename(title); return true; }
export function doArchive(): boolean { board?.archive(); return true; }
export function doToggle(itemId: number): boolean { board?.toggle(itemId); return true; }
export function doAddItem(text: string): boolean { board?.addItem(text); return true; }
export function doRetry(col: string): boolean { if (isCol(col)) board?.retry(col); return true; }
export function doRestore(id: number): boolean { archivePage?.restore(id); return true; }
