import * as api from './src/api.js';

// The board's and the archive's models. Each page keeps what the server last
// said (`base`) and the person's writes that the server has not answered yet
// (`ops`). What the page shows is the base with the pending writes laid over it,
// so a declined write simply drops out and everything it touched goes back,
// while a server answer that arrives meanwhile keeps the other pending writes.
//
// After writes settle, the page asks the server again (quietly, keeping what it
// shows) because other people change the same board. A read asked while one of
// this page's writes was out may or may not include that write, so its answer
// is put aside and asked again once the writes are done.

type Column = 'todo' | 'doing' | 'done';
const COLS: Column[] = ['todo', 'doing', 'done'];
const NAMES: Record<Column, string> = { todo: 'To do', doing: 'Doing', done: 'Done' };
const WIP_LIMIT = 3;

type Card = { id: number; title: string; done: number; total: number };
type Item = { id: number; text: string; done: boolean };
type Status = 'loading' | 'ok' | 'error';

type CardV = {
  key: string; id: number; label: string; real: boolean;
  showLeft: boolean; showRight: boolean; showUp: boolean; showDown: boolean;
  leftOff: boolean; rightOff: boolean;
};
type ColV = { name: string; head: string; loading: boolean; failed: boolean; error: string; cards: CardV[] };
type ItemV = { key: string; id: number; label: string; real: boolean };
type BoardV = {
  cols: ColV[]; moveError: string; addError: string; archiveError: string;
  selected: boolean; selTitle: string; selColumn: string; renameError: string; itemError: string;
  clLoading: boolean; clFailed: boolean; clError: string; clReady: boolean; items: ItemV[]; progress: string;
};
type ArchRow = { id: number; label: string };
type ArchV = { loading: boolean; failed: boolean; error: string; rows: ArchRow[]; restoreError: string };

type Op =
  | { kind: 'move'; seq: number; id: number; to: Column; index: number }
  | { kind: 'add'; seq: number; title: string }
  | { kind: 'archive'; seq: number; id: number }
  | { kind: 'rename'; seq: number; id: number; title: string }
  | { kind: 'toggle'; seq: number; cardId: number; itemId: number; done: boolean; delta: number }
  | { kind: 'addItem'; seq: number; cardId: number; text: string };

let nextSeq = 1;
const seq = () => nextSeq++;

function message(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === 'object' && typeof (e as { message?: unknown }).message === 'string') return (e as { message: string }).message;
  return String(e);
}

function str(v: unknown): string { return typeof v === 'string' ? v : v == null ? '' : String(v); }
function num(v: unknown): number { const n = Number(v); return Number.isFinite(n) ? n : 0; }

function cleanCards(v: unknown): Card[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<number>();
  const out: Card[] = [];
  for (const c of v) {
    if (!c || typeof c !== 'object') continue;
    const id = num(c.id);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, title: str(c.title), done: num(c.done), total: num(c.total) });
  }
  return out;
}

function cleanItems(v: unknown): Item[] {
  if (!Array.isArray(v)) return [];
  const out: Item[] = [];
  for (const i of v) {
    if (!i || typeof i !== 'object') continue;
    out.push({ id: num(i.id), text: str(i.text), done: i.done === true });
  }
  return out;
}

// Pushes a fresh view to every reader of a page, at most once per microtask.
class Hub<V> {
  private subs = new Set<ReadableStreamDefaultController<V>>();
  private scheduled = false;
  constructor(private render: () => V) {}
  stream(): ReadableStream<V> {
    let ctrl: ReadableStreamDefaultController<V> | null = null;
    return new ReadableStream<V>({
      start: c => { ctrl = c; this.subs.add(c); c.enqueue(this.render()); },
      cancel: () => { if (ctrl) this.subs.delete(ctrl); },
    });
  }
  emit() {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      if (!this.subs.size) return;
      const v = this.render();
      for (const c of [...this.subs]) {
        try { c.enqueue(v); } catch { this.subs.delete(c); }
      }
    });
  }
  close() {
    for (const c of this.subs) { try { c.close(); } catch { /* already closed */ } }
    this.subs.clear();
  }
}

// ---------------------------------------------------------------- the board

type Checklist = { cardId: number; status: Status; error: string; items: Item[]; req: number };

class BoardPage {
  alive = true;
  hub = new Hub<BoardV>(() => this.view());
  base: Record<Column, Card[]> = { todo: [], doing: [], done: [] };
  status: Record<Column, Status> = { todo: 'loading', doing: 'loading', done: 'loading' };
  colError: Record<Column, string> = { todo: '', doing: '', done: '' };
  colReq: Record<Column, number> = { todo: 0, doing: 0, done: 0 };
  ops: Op[] = [];
  out = 0;          // writes in flight
  epoch = 0;        // bumped when a write is sent
  dirtyCols = false;
  dirtyList = false;
  moveError = '';
  addError = '';
  archiveError = '';
  renameError = '';
  itemError = '';
  selected: number | null = null;
  cl: Checklist | null = null;

  constructor(public gen: number) {
    for (const c of COLS) this.fetchColumn(c, false);
  }

  dispose() { this.alive = false; this.hub.close(); }
  emit() { if (this.alive) this.hub.emit(); }

  // ---- reads

  fetchColumn(col: Column, quiet: boolean) {
    const req = seq();
    const epoch = this.epoch;
    this.colReq[col] = req;
    if (!quiet) { this.status[col] = 'loading'; this.colError[col] = ''; this.emit(); }
    let call: Promise<unknown>;
    try { call = api.fetchCards(col); } catch (e) { call = Promise.reject(e); }
    call.then(cards => {
      if (!this.alive || this.colReq[col] !== req) return;
      const consistent = this.out === 0 && this.epoch === epoch;
      if (!consistent) {
        this.dirtyCols = true;
        // Keep what is shown; a first load still has to show something.
        if (this.status[col] === 'ok') { this.flush(); return; }
      }
      this.base[col] = cleanCards(cards);
      this.status[col] = 'ok';
      this.colError[col] = '';
      this.dropLostSelection();
      this.emit();
      this.flush();
    }, e => {
      if (!this.alive || this.colReq[col] !== req) return;
      // A quiet re-ask that fails keeps the cards already shown.
      if (this.status[col] === 'ok') return;
      this.status[col] = 'error';
      this.colError[col] = message(e);
      this.emit();
    });
  }

  fetchChecklist(cardId: number, quiet: boolean) {
    const req = seq();
    const epoch = this.epoch;
    if (!quiet || !this.cl || this.cl.cardId !== cardId) {
      this.cl = { cardId, status: 'loading', error: '', items: [], req };
    } else {
      this.cl.req = req;
    }
    this.emit();
    let call: Promise<unknown>;
    try { call = api.fetchChecklist(cardId); } catch (e) { call = Promise.reject(e); }
    call.then(items => {
      const cl = this.cl;
      if (!this.alive || !cl || cl.req !== req) return;
      const consistent = this.out === 0 && this.epoch === epoch;
      if (!consistent) {
        this.dirtyList = true;
        if (cl.status === 'ok') { this.flush(); return; }
      }
      cl.items = cleanItems(items);
      cl.status = 'ok';
      cl.error = '';
      this.emit();
      this.flush();
    }, e => {
      const cl = this.cl;
      if (!this.alive || !cl || cl.req !== req) return;
      if (cl.status === 'ok') return;
      cl.status = 'error';
      cl.error = message(e);
      this.emit();
    });
  }

  // Ask again what the settled writes may have changed, once none is out.
  flush() {
    if (!this.alive || this.out > 0) return;
    if (this.dirtyCols) {
      this.dirtyCols = false;
      for (const c of COLS) if (this.status[c] === 'ok') this.fetchColumn(c, true);
    }
    if (this.dirtyList) {
      this.dirtyList = false;
      if (this.cl && this.cl.status === 'ok') this.fetchChecklist(this.cl.cardId, true);
    }
  }

  dropLostSelection() {
    if (this.selected == null) return;
    if (COLS.some(c => this.status[c] !== 'ok')) return;
    if (!this.locate(this.selected)) { this.selected = null; this.cl = null; }
  }

  // ---- writes

  write<T>(op: Op, call: () => Promise<T>, accepted: (r: T) => void, declined: (m: string) => void, touches: { cols: boolean; list: boolean }) {
    this.ops.push(op);
    this.out++;
    this.epoch++;
    this.emit();
    let p: Promise<T>;
    try { p = call(); } catch (e) { p = Promise.reject(e); }
    const settle = (fn: () => void) => {
      if (!this.alive) return;
      this.ops = this.ops.filter(o => o !== op);
      this.out--;
      fn();
      if (touches.cols) this.dirtyCols = true;
      if (touches.list) this.dirtyList = true;
      this.dropLostSelection();
      this.emit();
      this.flush();
    };
    p.then(r => settle(() => accepted(r)), e => settle(() => declined(message(e))));
  }

  baseCard(id: number): Card | null {
    for (const c of COLS) {
      const card = this.base[c].find(k => k.id === id);
      if (card) return card;
    }
    return null;
  }

  // ---- what is shown

  shown(): { cols: Record<Column, Card[]>; adding: { key: string; label: string }[] } {
    const cols: Record<Column, Card[]> = {
      todo: this.base.todo.map(c => ({ ...c })),
      doing: this.base.doing.map(c => ({ ...c })),
      done: this.base.done.map(c => ({ ...c })),
    };
    const adding: { key: string; label: string }[] = [];
    const find = (id: number) => {
      for (const c of COLS) {
        const i = cols[c].findIndex(k => k.id === id);
        if (i >= 0) return { col: c, i, card: cols[c][i] };
      }
      return null;
    };
    for (const op of this.ops) {
      switch (op.kind) {
        case 'move': {
          if (this.status[op.to] !== 'ok') break;
          const at = find(op.id);
          if (!at) break;
          cols[at.col].splice(at.i, 1);
          cols[op.to].splice(Math.max(0, Math.min(op.index, cols[op.to].length)), 0, at.card);
          break;
        }
        case 'add':
          adding.push({ key: `adding-${op.seq}`, label: `${op.title} (adding…)` });
          break;
        case 'archive': {
          const at = find(op.id);
          if (at) cols[at.col].splice(at.i, 1);
          break;
        }
        case 'rename': {
          const at = find(op.id);
          if (at) at.card.title = op.title;
          break;
        }
        case 'toggle': {
          const at = find(op.cardId);
          if (at) at.card.done = Math.max(0, at.card.done + op.delta);
          break;
        }
        case 'addItem': {
          const at = find(op.cardId);
          if (at) at.card.total += 1;
          break;
        }
      }
    }
    for (const c of COLS) if (this.status[c] !== 'ok') cols[c] = [];
    return { cols, adding };
  }

  locate(id: number, cols = this.shown().cols): { col: Column; i: number; card: Card } | null {
    for (const c of COLS) {
      const i = cols[c].findIndex(k => k.id === id);
      if (i >= 0) return { col: c, i, card: cols[c][i] };
    }
    return null;
  }

  shownItems(): { key: string; id: number; text: string; done: boolean; real: boolean }[] {
    const cl = this.cl;
    if (!cl || cl.status !== 'ok') return [];
    const items = cl.items.map(i => ({ key: `item-${i.id}`, id: i.id, text: i.text, done: i.done, real: true }));
    for (const op of this.ops) {
      if (op.kind === 'toggle' && op.cardId === cl.cardId) {
        const it = items.find(i => i.real && i.id === op.itemId);
        if (it) it.done = op.done;
      } else if (op.kind === 'addItem' && op.cardId === cl.cardId) {
        items.push({ key: `adding-${op.seq}`, id: 0, text: op.text, done: false, real: false });
      }
    }
    return items;
  }

  view(): BoardV {
    const { cols, adding } = this.shown();
    const doingFull = cols.doing.length >= WIP_LIMIT;
    const colsV: ColV[] = COLS.map((name, ci) => {
      const cards = cols[name];
      const ok = this.status[name] === 'ok';
      const blocked = (to: Column | undefined) =>
        !to || this.status[to] !== 'ok' || (to === 'doing' && doingFull);
      const cardsV: CardV[] = cards.map((k, i) => ({
        key: `card-${k.id}`,
        id: k.id,
        label: `#${k.id} ${k.title} · ${k.done}/${k.total}`,
        real: true,
        showLeft: ci > 0,
        showRight: ci < COLS.length - 1,
        showUp: i > 0,
        showDown: i < cards.length - 1,
        leftOff: blocked(COLS[ci - 1]),
        rightOff: blocked(COLS[ci + 1]),
      }));
      if (name === 'todo') {
        for (const a of adding) {
          cardsV.push({
            key: a.key, id: 0, label: a.label, real: false,
            showLeft: false, showRight: false, showUp: false, showDown: false, leftOff: true, rightOff: true,
          });
        }
      }
      return {
        name,
        // The heading counts every card the column shows, cards being added included.
        head: ok ? `${NAMES[name]} (${cardsV.length})` : NAMES[name],
        loading: this.status[name] === 'loading',
        failed: this.status[name] === 'error',
        error: this.colError[name],
        cards: cardsV,
      };
    });

    const sel = this.selected == null ? null : this.locate(this.selected, cols);
    const cl = this.cl && sel && this.cl.cardId === sel.card.id ? this.cl : null;
    const items = cl ? this.shownItems() : [];
    const doneCount = items.filter(i => i.done).length;
    return {
      cols: colsV,
      moveError: this.moveError,
      addError: this.addError,
      archiveError: this.archiveError,
      selected: !!sel,
      selTitle: sel ? `#${sel.card.id} ${sel.card.title}` : '',
      selColumn: sel ? `in ${NAMES[sel.col]}` : '',
      renameError: sel ? this.renameError : '',
      itemError: sel ? this.itemError : '',
      clLoading: !!cl && cl.status === 'loading',
      clFailed: !!cl && cl.status === 'error',
      clError: cl && cl.status === 'error' ? `checklist error: ${cl.error}` : '',
      clReady: !!cl && cl.status === 'ok',
      items: items.map(i => ({
        key: i.key,
        id: i.id,
        label: `[${i.done ? 'x' : ' '}] ${i.text}${i.real ? '' : ' (adding…)'}`,
        real: i.real,
      })),
      progress: `${doneCount}/${items.length} done`,
    };
  }

  // ---- the person's actions

  move(id: number, dir: string) {
    const { cols } = this.shown();
    const at = this.locate(id, cols);
    if (!at) return;
    const ci = COLS.indexOf(at.col);
    let to: Column;
    let index: number;
    if (dir === 'left' || dir === 'right') {
      const t = COLS[ci + (dir === 'left' ? -1 : 1)];
      if (!t || this.status[t] !== 'ok') return;
      if (t === 'doing' && cols.doing.length >= WIP_LIMIT) return;
      to = t;
      index = cols[t].length;
    } else if (dir === 'up') {
      if (at.i === 0) return;
      to = at.col;
      index = at.i - 1;
    } else if (dir === 'down') {
      if (at.i >= cols[at.col].length - 1) return;
      to = at.col;
      index = at.i + 1;
    } else {
      return;
    }
    this.moveError = '';
    const op: Op = { kind: 'move', seq: seq(), id, to, index };
    this.write(op, () => api.moveCard(id, to, index), () => {
      const from = COLS.find(c => this.base[c].some(k => k.id === id));
      if (!from) return;
      const i = this.base[from].findIndex(k => k.id === id);
      const [card] = this.base[from].splice(i, 1);
      this.base[to].splice(Math.max(0, Math.min(index, this.base[to].length)), 0, card);
    }, m => { this.moveError = `move error: ${m}`; }, { cols: true, list: false });
  }

  select(id: number) {
    if (!this.locate(id)) return;
    this.renameError = '';
    this.itemError = '';
    if (this.selected === id && this.cl && this.cl.status !== 'error') { this.emit(); return; }
    this.selected = id;
    this.fetchChecklist(id, false);
  }

  addCard(title: string) {
    const t = title.trim();
    if (!t) return;
    this.addError = '';
    const op: Op = { kind: 'add', seq: seq(), title: t };
    this.write(op, () => api.addCard('todo', t), r => {
      const id = num(r && r.id);
      if (!this.baseCard(id)) this.base.todo.push({ id, title: str(r && r.title) || t, done: 0, total: 0 });
    }, m => { this.addError = `add error: ${m}`; }, { cols: true, list: false });
  }

  rename(title: string) {
    const id = this.selected;
    const t = title.trim();
    if (id == null || !t || !this.locate(id)) return;
    this.renameError = '';
    const op: Op = { kind: 'rename', seq: seq(), id, title: t };
    this.write(op, () => api.renameCard(id, t), r => {
      const card = this.baseCard(id);
      if (card) card.title = str(r && r.title) || t;
    }, m => { if (this.selected === id) this.renameError = `rename error: ${m}`; }, { cols: true, list: false });
  }

  archive() {
    const id = this.selected;
    if (id == null || !this.locate(id)) return;
    this.selected = null;
    this.cl = null;
    this.renameError = '';
    this.itemError = '';
    this.archiveError = '';
    const op: Op = { kind: 'archive', seq: seq(), id };
    this.write(op, () => api.archiveCard(id), () => {
      for (const c of COLS) this.base[c] = this.base[c].filter(k => k.id !== id);
    }, m => { this.archiveError = `archive error: ${m}`; }, { cols: true, list: false });
  }

  toggle(itemId: number) {
    const cl = this.cl;
    const cardId = this.selected;
    if (!cl || cardId == null || cl.cardId !== cardId || cl.status !== 'ok') return;
    const item = this.shownItems().find(i => i.real && i.id === itemId);
    if (!item) return;
    const done = !item.done;
    const delta = done ? 1 : -1;
    this.itemError = '';
    const op: Op = { kind: 'toggle', seq: seq(), cardId, itemId, done, delta };
    this.write(op, () => api.toggleItem(cardId, itemId, done), r => {
      const now = r && typeof r.done === 'boolean' ? r.done : done;
      const list = this.cl && this.cl.cardId === cardId ? this.cl.items : null;
      const it = list ? list.find(i => i.id === itemId) : null;
      const was = it ? it.done : !done;
      if (it) it.done = now;
      const card = this.baseCard(cardId);
      if (card && was !== now) card.done = Math.max(0, Math.min(card.total, card.done + (now ? 1 : -1)));
    }, m => { if (this.selected === cardId) this.itemError = `item error: ${m}`; }, { cols: true, list: true });
  }

  addItem(text: string) {
    const cardId = this.selected;
    const t = text.trim();
    if (cardId == null || !t || !this.locate(cardId)) return;
    this.itemError = '';
    const op: Op = { kind: 'addItem', seq: seq(), cardId, text: t };
    this.write(op, () => api.addItem(cardId, t), r => {
      const cl = this.cl;
      if (cl && cl.cardId === cardId && cl.status === 'ok' && !cl.items.some(i => i.id === num(r && r.id))) {
        cl.items.push({ id: num(r && r.id), text: str(r && r.text) || t, done: !!(r && r.done) });
      }
      const card = this.baseCard(cardId);
      if (card) card.total += 1;
    }, m => { if (this.selected === cardId) this.itemError = `item error: ${m}`; }, { cols: true, list: true });
  }

  retry(col: string) {
    const c = COLS.find(k => k === col);
    if (!c || this.status[c] !== 'error') return;
    this.fetchColumn(c, false);
  }
}

// -------------------------------------------------------------- the archive

class ArchivePage {
  alive = true;
  hub = new Hub<ArchV>(() => this.view());
  base: { id: number; title: string }[] = [];
  status: Status = 'loading';
  error = '';
  req = 0;
  ops: { seq: number; id: number }[] = [];
  out = 0;
  epoch = 0;
  dirty = false;
  restoreError = '';

  constructor(public gen: number) { this.fetch(false); }

  dispose() { this.alive = false; this.hub.close(); }
  emit() { if (this.alive) this.hub.emit(); }

  fetch(quiet: boolean) {
    const req = seq();
    const epoch = this.epoch;
    this.req = req;
    if (!quiet) { this.status = 'loading'; this.error = ''; this.emit(); }
    let call: Promise<unknown>;
    try { call = api.fetchArchived(); } catch (e) { call = Promise.reject(e); }
    call.then(rows => {
      if (!this.alive || this.req !== req) return;
      const consistent = this.out === 0 && this.epoch === epoch;
      if (!consistent) {
        this.dirty = true;
        if (this.status === 'ok') { this.flush(); return; }
      }
      this.base = Array.isArray(rows)
        ? rows.filter(r => r && typeof r === 'object').map(r => ({ id: num(r.id), title: str(r.title) }))
        : [];
      this.status = 'ok';
      this.emit();
      this.flush();
    }, e => {
      if (!this.alive || this.req !== req) return;
      if (this.status === 'ok') return;
      this.status = 'error';
      this.error = message(e);
      this.emit();
    });
  }

  flush() {
    if (!this.alive || this.out > 0 || !this.dirty) return;
    this.dirty = false;
    if (this.status === 'ok') this.fetch(true);
  }

  restore(id: number) {
    if (this.status !== 'ok' || !this.view().rows.some(r => r.id === id)) return;
    this.restoreError = '';
    const op = { seq: seq(), id };
    this.ops.push(op);
    this.out++;
    this.epoch++;
    this.emit();
    let p: Promise<unknown>;
    try { p = api.restoreCard(id); } catch (e) { p = Promise.reject(e); }
    const settle = (fn: () => void) => {
      if (!this.alive) return;
      this.ops = this.ops.filter(o => o !== op);
      this.out--;
      fn();
      this.dirty = true;
      this.emit();
      this.flush();
    };
    p.then(
      () => settle(() => { this.base = this.base.filter(r => r.id !== id); }),
      e => settle(() => { this.restoreError = `restore error: ${message(e)}`; }),
    );
  }

  view(): ArchV {
    const gone = new Set(this.ops.map(o => o.id));
    const rows = this.status === 'ok' ? this.base.filter(r => !gone.has(r.id)) : [];
    return {
      loading: this.status === 'loading',
      failed: this.status === 'error',
      error: this.status === 'error' ? `archive error: ${this.error}` : '',
      rows: rows.map(r => ({ id: r.id, label: `#${r.id} ${r.title}` })),
      restoreError: this.restoreError,
    };
  }
}

// ------------------------------------------------------------ the sources

let boardPage: BoardPage | null = null;
let archivePage: ArchivePage | null = null;

function boardFor(gen: number): BoardPage | null {
  return boardPage && boardPage.alive && boardPage.gen === gen ? boardPage : null;
}
function archiveFor(gen: number): ArchivePage | null {
  return archivePage && archivePage.alive && archivePage.gen === gen ? archivePage : null;
}

/** The board page's view, as a stream; a new generation starts a new page. */
// The host reads a returned ReadableStream as a live read (trusted browser
// sources); the declared type is the shape of each reply.
export function boardView(gen: number): BoardV {
  if (!boardFor(gen)) {
    boardPage?.dispose();
    archivePage?.dispose();
    archivePage = null;
    boardPage = new BoardPage(gen);
  }
  return boardPage!.hub.stream() as unknown as BoardV;
}

/** The archive page's view, as a stream; a new generation starts a new page. */
export function archiveView(gen: number): ArchV {
  if (!archiveFor(gen)) {
    archivePage?.dispose();
    boardPage?.dispose();
    boardPage = null;
    archivePage = new ArchivePage(gen);
  }
  return archivePage!.hub.stream() as unknown as ArchV;
}

export function retryColumn(gen: number, column: string): boolean {
  boardFor(gen)?.retry(column);
  return true;
}

export function moveUi(gen: number, id: number, dir: string): boolean {
  boardFor(gen)?.move(id, dir);
  return true;
}

export function selectUi(gen: number, id: number): boolean {
  boardFor(gen)?.select(id);
  return true;
}

export function addCardUi(gen: number, title: string): boolean {
  boardFor(gen)?.addCard(title);
  return true;
}

export function renameUi(gen: number, title: string): boolean {
  boardFor(gen)?.rename(title);
  return true;
}

export function archiveUi(gen: number): boolean {
  boardFor(gen)?.archive();
  return true;
}

export function toggleUi(gen: number, itemId: number): boolean {
  boardFor(gen)?.toggle(itemId);
  return true;
}

export function addItemUi(gen: number, text: string): boolean {
  boardFor(gen)?.addItem(text);
  return true;
}

export function restoreUi(gen: number, id: number): boolean {
  archiveFor(gen)?.restore(id);
  return true;
}
