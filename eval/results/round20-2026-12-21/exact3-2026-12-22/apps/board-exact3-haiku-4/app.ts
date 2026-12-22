import * as api from './src/api.js';

// The board model. Contract draws the snapshots that boardSnap and archiveSnap return.
// Each press (runOp) changes the model at once, then asks the server; a declined write is
// undone from the model and an accepted one stays. Each runOp resolves when its server
// answer has been applied, and Contract asks the snapshot again then (`refreshes`).
// Nothing is re-fetched after a write.

type ColName = 'todo' | 'doing' | 'done';
const NAMES: ColName[] = ['todo', 'doing', 'done'];
const HEADS: Record<ColName, string> = { todo: 'To do', doing: 'Doing', done: 'Done' };
const WIP = 3;

function msg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

interface Card { key: string; id: number; title: string; done: number; total: number; adding: boolean }
interface Col { status: 'loading' | 'ok' | 'error'; error: string; cards: Card[] }
interface Item { key: string; id: number; text: string; done: boolean; adding: boolean }
interface Checklist { status: 'loading' | 'ok' | 'error'; error: string; items: Item[] }
interface Archived { key: string; id: number; title: string }

interface CardView {
  rowKey: string; id: number; label: string; adding: boolean;
  canLeft: boolean; canRight: boolean; canUp: boolean; canDown: boolean;
  leftOff: boolean; rightOff: boolean;
}
interface ColumnView { name: string; heading: string; status: string; error: string; cards: CardView[] }
interface ItemView { rowKey: string; id: number; label: string; adding: boolean }
interface DetailView {
  shown: boolean; id: number; heading: string; colName: string; renameError: string; itemError: string;
  status: string; checklistError: string; progress: string; items: ItemView[];
}
interface BoardView { columns: ColumnView[]; detail: DetailView; moveError: string; addError: string; archiveError: string }
interface ArchRow { rowKey: string; id: number; label: string }
interface ArchiveView { status: string; error: string; rows: ArchRow[]; restoreError: string }

class Session {
  alive = true;
  seq = 0;
  cols: Record<ColName, Col> = {
    todo: { status: 'loading', error: '', cards: [] },
    doing: { status: 'loading', error: '', cards: [] },
    done: { status: 'loading', error: '', cards: [] },
  };
  sel = 0;
  moveError = '';
  addError = '';
  archiveError = '';
  renameError = '';
  itemError = '';
  lists = new Map<number, Checklist>();
  arch: { status: 'loading' | 'ok' | 'error'; error: string; rows: Archived[] } = { status: 'loading', error: '', rows: [] };
  restoreError = '';

  constructor(readonly kind: 'board' | 'archive', readonly visit: number) {}

  close(): void {
    this.alive = false;
  }

  find(id: number): { col: ColName; index: number; card: Card } | null {
    if (id <= 0) return null;
    for (const col of NAMES) {
      const index = this.cols[col].cards.findIndex(c => c.id === id);
      if (index >= 0) return { col, index, card: this.cols[col].cards[index] };
    }
    return null;
  }

  removeCard(card: Card): void {
    for (const col of NAMES) {
      const list = this.cols[col].cards;
      const i = list.indexOf(card);
      if (i >= 0) { list.splice(i, 1); return; }
    }
  }

  loadColumn(name: ColName): Promise<void> {
    const col: Col = { status: 'loading', error: '', cards: [] };
    this.cols[name] = col;
    return api.fetchCards(name).then(
      cards => {
        if (!this.alive || this.cols[name] !== col) return;
        col.status = 'ok';
        col.cards = cards.map(c => ({ key: `c${c.id}`, id: c.id, title: c.title, done: c.done, total: c.total, adding: false }));
      },
      e => {
        if (!this.alive || this.cols[name] !== col) return;
        col.status = 'error';
        col.error = `error: ${msg(e)}`;
      },
    );
  }

  loadArchive(): Promise<void> {
    const a = this.arch;
    return api.fetchArchived().then(
      list => {
        if (!this.alive || this.arch !== a) return;
        a.status = 'ok';
        a.rows = list.map(r => ({ key: `a${r.id}`, id: r.id, title: r.title }));
      },
      e => {
        if (!this.alive || this.arch !== a) return;
        a.status = 'error';
        a.error = `archive error: ${msg(e)}`;
      },
    );
  }

  retry(name: ColName): Promise<void> {
    return this.cols[name].status === 'error' ? this.loadColumn(name) : Promise.resolve();
  }

  step(id: number, dir: string): Promise<void> {
    const f = this.find(id);
    if (!f || f.card.adding) return Promise.resolve();
    const card = f.card;
    const from = f.col;
    const fromList = this.cols[from].cards;
    const index = f.index;
    let target: ColName = from;
    let toIndex = index;
    this.moveError = '';
    if (dir === 'left' || dir === 'right') {
      const ti = NAMES.indexOf(from) + (dir === 'left' ? -1 : 1);
      if (ti < 0 || ti >= NAMES.length) return Promise.resolve();
      target = NAMES[ti];
      if (this.cols[target].status !== 'ok') return Promise.resolve();
      if (target === 'doing' && this.cols.doing.cards.length >= WIP) return Promise.resolve();
      toIndex = this.cols[target].cards.length;
      fromList.splice(index, 1);
      this.cols[target].cards.push(card);
    } else if (dir === 'up' || dir === 'down') {
      const j = index + (dir === 'up' ? -1 : 1);
      if (j < 0 || j >= fromList.length || fromList[j].adding) return Promise.resolve();
      toIndex = j;
      fromList.splice(index, 1);
      fromList.splice(j, 0, card);
    } else {
      return Promise.resolve();
    }
    return api.moveCard(card.id, target, toIndex).then(
      () => {},
      e => {
        if (!this.alive) return;
        this.removeCard(card);
        const origin = this.cols[from].cards;
        origin.splice(Math.min(index, origin.length), 0, card);
        this.moveError = `move error: ${msg(e)}`;
      },
    );
  }

  addNew(title: string): Promise<void> {
    if (this.cols.todo.status !== 'ok') return Promise.resolve();
    this.addError = '';
    const card: Card = { key: `n${++this.seq}`, id: 0, title, done: 0, total: 0, adding: true };
    this.cols.todo.cards.push(card);
    return api.addCard('todo', title).then(
      c => {
        if (!this.alive) return;
        card.id = c.id;
        card.adding = false;
      },
      e => {
        if (!this.alive) return;
        this.removeCard(card);
        this.addError = `add error: ${msg(e)}`;
      },
    );
  }

  select(id: number): Promise<void> {
    const f = this.find(id);
    if (!f) return Promise.resolve();
    this.sel = id;
    this.renameError = '';
    this.itemError = '';
    const known = this.lists.get(id);
    if (known && known.status !== 'error') return Promise.resolve();
    const fresh: Checklist = { status: 'loading', error: '', items: [] };
    this.lists.set(id, fresh);
    return api.fetchChecklist(id).then(
      items => {
        if (!this.alive || this.lists.get(id) !== fresh) return;
        fresh.status = 'ok';
        fresh.items = items.map(it => ({ key: `i${it.id}`, id: it.id, text: it.text, done: it.done, adding: false }));
        const card = this.find(id)?.card;
        if (card) { card.done = fresh.items.filter(i => i.done).length; card.total = fresh.items.length; }
      },
      e => {
        if (!this.alive || this.lists.get(id) !== fresh) return;
        fresh.status = 'error';
        fresh.error = `checklist error: ${msg(e)}`;
      },
    );
  }

  rename(id: number, title: string): Promise<void> {
    const f = this.find(id);
    if (!f || f.card.adding) return Promise.resolve();
    const card = f.card;
    const prev = card.title;
    this.renameError = '';
    card.title = title;
    return api.renameCard(id, title).then(
      () => {},
      e => {
        if (!this.alive) return;
        card.title = prev;
        if (this.sel === id) this.renameError = `rename error: ${msg(e)}`;
      },
    );
  }

  archive(id: number): Promise<void> {
    const f = this.find(id);
    if (!f || f.card.adding) return Promise.resolve();
    const { card, col, index } = f;
    this.archiveError = '';
    this.removeCard(card);
    if (this.sel === id) { this.sel = 0; this.renameError = ''; this.itemError = ''; }
    return api.archiveCard(id).then(
      () => {},
      e => {
        if (!this.alive) return;
        const list = this.cols[col].cards;
        list.splice(Math.min(index, list.length), 0, card);
        this.archiveError = `archive error: ${msg(e)}`;
      },
    );
  }

  toggle(cardId: number, itemId: number): Promise<void> {
    const l = this.lists.get(cardId);
    if (!l || l.status !== 'ok') return Promise.resolve();
    const it = l.items.find(i => i.id === itemId);
    if (!it || it.adding) return Promise.resolve();
    const card = this.find(cardId)?.card;
    const flip = !it.done;
    this.itemError = '';
    it.done = flip;
    if (card) card.done += flip ? 1 : -1;
    return api.toggleItem(cardId, itemId, flip).then(
      () => {},
      e => {
        if (!this.alive) return;
        it.done = !flip;
        if (card) card.done += flip ? -1 : 1;
        if (this.sel === cardId) this.itemError = `item error: ${msg(e)}`;
      },
    );
  }

  addItem(cardId: number, text: string): Promise<void> {
    const l = this.lists.get(cardId);
    if (!l || l.status !== 'ok') return Promise.resolve();
    const card = this.find(cardId)?.card;
    this.itemError = '';
    const it: Item = { key: `n${++this.seq}`, id: 0, text, done: false, adding: true };
    l.items.push(it);
    if (card) card.total += 1;
    return api.addItem(cardId, text).then(
      saved => {
        if (!this.alive) return;
        it.id = saved.id;
        it.done = saved.done;
        it.adding = false;
      },
      e => {
        if (!this.alive) return;
        const i = l.items.indexOf(it);
        if (i >= 0) l.items.splice(i, 1);
        if (card) card.total -= 1;
        if (this.sel === cardId) this.itemError = `item error: ${msg(e)}`;
      },
    );
  }

  restore(id: number): Promise<void> {
    const a = this.arch;
    if (a.status !== 'ok') return Promise.resolve();
    const i = a.rows.findIndex(r => r.id === id);
    if (i < 0) return Promise.resolve();
    const row = a.rows[i];
    a.rows.splice(i, 1);
    this.restoreError = '';
    return api.restoreCard(id).then(
      () => {},
      e => {
        if (!this.alive) return;
        a.rows.splice(Math.min(i, a.rows.length), 0, row);
        this.restoreError = `restore error: ${msg(e)}`;
      },
    );
  }
}

// The current page's session. A new visit to a page replaces it.
let cur: Session | null = null;

function sessionFor(visit: number, kind: 'board' | 'archive'): Session {
  if (!cur || !cur.alive || cur.visit !== visit || cur.kind !== kind) {
    if (cur) cur.close();
    cur = new Session(kind, visit);
  }
  return cur;
}

function cardView(col: ColName, i: number, c: Card, s: Session): CardView {
  const list = s.cols[col].cards;
  const ci = NAMES.indexOf(col);
  const left = ci > 0 ? NAMES[ci - 1] : null;
  const right = ci < NAMES.length - 1 ? NAMES[ci + 1] : null;
  const doingFull = s.cols.doing.cards.length >= WIP;
  const canLeft = !c.adding && left !== null && s.cols[left].status === 'ok';
  const canRight = !c.adding && right !== null && s.cols[right].status === 'ok';
  const above = i > 0 ? list[i - 1] : null;
  const below = i < list.length - 1 ? list[i + 1] : null;
  const label = c.adding ? `${c.title} (adding…)` : `#${c.id} ${c.title} · ${c.done}/${c.total}`;
  return {
    rowKey: `${c.key}|${label}`,
    id: c.id,
    label,
    adding: c.adding,
    canLeft,
    canRight,
    canUp: !c.adding && above !== null && !above.adding,
    canDown: !c.adding && below !== null && !below.adding,
    leftOff: canLeft && col === 'done' && doingFull,
    rightOff: canRight && col === 'todo' && doingFull,
  };
}

function detailView(s: Session): DetailView {
  const f = s.find(s.sel);
  const l = s.sel > 0 ? s.lists.get(s.sel) : undefined;
  const items = l && l.status === 'ok' ? l.items : [];
  const done = items.filter(i => i.done).length;
  return {
    shown: !!f,
    id: f ? f.card.id : 0,
    heading: f ? `#${f.card.id} ${f.card.title}` : '',
    colName: f ? HEADS[f.col] : '',
    renameError: f ? s.renameError : '',
    itemError: f ? s.itemError : '',
    status: f && l ? l.status : '',
    checklistError: f && l && l.status === 'error' ? l.error : '',
    progress: `${done}/${items.length} done`,
    items: items.map(i => ({
      rowKey: `${i.key}|${i.done}|${i.adding}`,
      id: i.id,
      label: i.adding ? `[ ] ${i.text} (adding…)` : `[${i.done ? 'x' : ' '}] ${i.text}`,
      adding: i.adding,
    })),
  };
}

function boardView(s: Session): BoardView {
  return {
    columns: NAMES.map(name => {
      const col = s.cols[name];
      return {
        name,
        heading: col.status === 'ok' ? `${HEADS[name]} (${col.cards.length})` : HEADS[name],
        status: col.status,
        error: col.error,
        cards: col.status === 'ok' ? col.cards.map((c, i) => cardView(name, i, c, s)) : [],
      };
    }),
    detail: detailView(s),
    moveError: s.moveError,
    addError: s.addError,
    archiveError: s.archiveError,
  };
}

function archiveView(s: Session): ArchiveView {
  const a = s.arch;
  return {
    status: a.status,
    error: a.error,
    rows: a.status === 'ok' ? a.rows.map(r => ({ rowKey: r.key, id: r.id, label: `#${r.id} ${r.title}` })) : [],
    restoreError: s.restoreError,
  };
}

// The board page as it stands. `rev` only asks again; `visit` names the page's visit.
export function boardSnap(visit: number, rev: number): BoardView {
  void rev;
  const s = cur && cur.alive && cur.kind === 'board' && cur.visit === visit ? cur : new Session('board', visit);
  return boardView(s);
}

// The archive page as it stands.
export function archiveSnap(visit: number, rev: number): ArchiveView {
  void rev;
  const s = cur && cur.alive && cur.kind === 'archive' && cur.visit === visit ? cur : new Session('archive', visit);
  return archiveView(s);
}

// Every press and load. Resolves when its server answer has been applied.
export function runOp(kind: string, id: number, sub: number, title: string, dir: string): Promise<{ ok: boolean }> {
  let work: Promise<void> = Promise.resolve();
  if (kind === 'load') {
    if (title === 'archive') work = sessionFor(id, 'archive').loadArchive();
    else work = sessionFor(id, 'board').loadColumn(title as ColName);
  } else {
    const s = cur;
    if (s && s.alive) {
      switch (kind) {
        case 'select': work = s.select(id); break;
        case 'step': work = s.step(id, dir); break;
        case 'add': work = s.addNew(title); break;
        case 'rename': work = s.rename(id, title); break;
        case 'archive': work = s.archive(id); break;
        case 'toggle': work = s.toggle(id, sub); break;
        case 'addItem': work = s.addItem(id, title); break;
        case 'restore': work = s.restore(id); break;
        case 'retry': work = s.retry(title as ColName); break;
        default: break;
      }
    }
  }
  return work.then(() => ({ ok: true }), () => ({ ok: true }));
}
