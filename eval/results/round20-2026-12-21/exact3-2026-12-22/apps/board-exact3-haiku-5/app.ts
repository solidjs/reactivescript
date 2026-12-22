import * as api from './src/api.js';

// The board's state lives here, in the page. Contract reads it through
// `snapshot`, and every write reports back through a mutation that refreshes it.

type Col = 'todo' | 'doing' | 'done';
type Ack = { ok: boolean };
type CardRec = { key: string; id: number; title: string; done: number; total: number; adding: boolean };
type ColState = { status: string; error: string; cards: CardRec[] };
type ItemRec = { key: string; id: number; text: string; done: boolean; adding: boolean };
type Checklist = { cardId: number; status: string; error: string; items: ItemRec[] };
type ArchRow = { key: string; id: number; title: string };
type ArchState = { status: string; error: string; rows: ArchRow[]; restoreError: string };

const COLS: Col[] = ['todo', 'doing', 'done'];
const LABEL: { [c: string]: string } = { todo: 'To do', doing: 'Doing', done: 'Done' };
const WIP = 3;
const OK: Ack = { ok: true };

// Each visit to a page starts a new session; work that finishes in an older
// session is dropped, so leaving a page discards what it was doing.
let session = 0;
let keys = 0;
const newKey = (): string => `k${++keys}`;
const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function freshCols(): Record<Col, ColState> {
  return {
    todo: { status: 'loading', error: '', cards: [] },
    doing: { status: 'loading', error: '', cards: [] },
    done: { status: 'loading', error: '', cards: [] },
  };
}

let cols = freshCols();
let selId = 0;
let checklist: Checklist = { cardId: 0, status: 'ready', error: '', items: [] };
let archive: ArchState = { status: 'loading', error: '', rows: [], restoreError: '' };
let errs = { move: '', add: '', rename: '', archive: '', item: '' };

// A visit to a page carries its generation; the first call of a new visit
// starts the page from scratch. Work that finishes in an older visit is dropped.
function enter(gen: number): void {
  if (gen === session) return;
  session = gen;
  cols = freshCols();
  selId = 0;
  checklist = { cardId: 0, status: 'ready', error: '', items: [] };
  errs = { move: '', add: '', rename: '', archive: '', item: '' };
  archive = { status: 'loading', error: '', rows: [], restoreError: '' };
}

function locate(id: number): { col: Col; index: number; card: CardRec } | undefined {
  for (const col of COLS) {
    const index = cols[col].cards.findIndex(c => c.id === id);
    if (index >= 0) return { col, index, card: cols[col].cards[index] };
  }
  return undefined;
}

function bump(cardId: number, field: 'done' | 'total', delta: number): void {
  const f = locate(cardId);
  if (f) f.card[field] += delta;
}

async function loadCol(col: Col, s: number): Promise<void> {
  cols[col] = { status: 'loading', error: '', cards: [] };
  try {
    const rows = await api.fetchCards(col);
    if (s === session) {
      cols[col] = {
        status: 'ready',
        error: '',
        cards: rows.map(r => ({ key: `c${r.id}`, id: r.id, title: r.title, done: r.done, total: r.total, adding: false })),
      };
    }
  } catch (e) {
    if (s === session) cols[col] = { status: 'error', error: msg(e), cards: [] };
  }
}

// One column's fetch. Each column is its own mutation, so each answer refreshes the view.
export async function loadColumn(col: string, gen: number): Promise<Ack> {
  enter(gen);
  await loadCol(col as Col, session);
  return OK;
}

// No-op write: its reply refreshes the view after the same action's TypeScript
// calls have changed the board.
export function nudge(): Ack {
  return OK;
}

// Moves a card one step: left/right to the bottom of the next column, up/down
// swapping with the neighbour. The change shows at once; a decline puts it back.
export async function moveDir(id: number, dir: string): Promise<Ack> {
  errs.move = '';
  const s = session;
  const f = locate(id);
  if (!f || f.card.adding) return OK;
  const from = f.col;
  const index = f.index;
  const card = f.card;
  let to: Col = from;
  let at = index;
  if (dir === 'up' || dir === 'down') {
    const near = cols[from].cards[dir === 'up' ? index - 1 : index + 1];
    if (!near || near.adding) return OK;
    at = dir === 'up' ? index - 1 : index + 1;
  } else {
    const next = COLS.indexOf(from) + (dir === 'right' ? 1 : -1);
    if (next < 0 || next >= COLS.length) return OK;
    to = COLS[next];
    if (cols[to].status !== 'ready') {
      errs.move = `${LABEL[to]} has not loaded`;
      return OK;
    }
    if (to === 'doing' && cols.doing.cards.length >= WIP) {
      errs.move = 'Doing is full';
      return OK;
    }
    at = cols[to].cards.length;
  }
  cols[from].cards.splice(index, 1);
  cols[to].cards.splice(at, 0, card);
  try {
    await api.moveCard(id, to, at);
  } catch (e) {
    if (s === session) {
      const now = locate(id);
      if (now) cols[now.col].cards.splice(now.index, 1);
      cols[from].cards.splice(index, 0, card);
      errs.move = msg(e);
    }
  }
  return OK;
}

export async function addCard(title: string): Promise<Ack> {
  errs.add = '';
  const t = title.trim();
  if (!t) return OK;
  if (cols.todo.status !== 'ready') {
    errs.add = 'To do has not loaded';
    return OK;
  }
  const s = session;
  const card: CardRec = { key: newKey(), id: 0, title: t, done: 0, total: 0, adding: true };
  cols.todo.cards.push(card);
  try {
    const r = await api.addCard('todo', t);
    if (s === session) {
      card.id = r.id;
      card.adding = false;
    }
  } catch (e) {
    if (s === session) {
      cols.todo.cards = cols.todo.cards.filter(c => c !== card);
      errs.add = msg(e);
    }
  }
  return OK;
}

export async function pickCard(id: number): Promise<Ack> {
  errs.rename = '';
  errs.item = '';
  if (!locate(id)) return OK;
  selId = id;
  checklist = { cardId: id, status: 'loading', error: '', items: [] };
  const s = session;
  try {
    const items = await api.fetchChecklist(id);
    if (s === session && checklist.cardId === id) {
      checklist = {
        cardId: id,
        status: 'ready',
        error: '',
        items: items.map(i => ({ key: newKey(), id: i.id, text: i.text, done: i.done, adding: false })),
      };
    }
  } catch (e) {
    if (s === session && checklist.cardId === id) checklist = { cardId: id, status: 'error', error: msg(e), items: [] };
  }
  return OK;
}

export async function renameSel(title: string): Promise<Ack> {
  errs.rename = '';
  const t = title.trim();
  const id = selId;
  const f = id ? locate(id) : undefined;
  if (!f || !t) return OK;
  const old = f.card.title;
  f.card.title = t;
  const s = session;
  try {
    await api.renameCard(id, t);
  } catch (e) {
    if (s === session) {
      const g = locate(id);
      if (g) g.card.title = old;
      if (selId === id) errs.rename = msg(e);
    }
  }
  return OK;
}

export async function archiveSel(): Promise<Ack> {
  errs.archive = '';
  const id = selId;
  const f = id ? locate(id) : undefined;
  if (!f) return OK;
  cols[f.col].cards.splice(f.index, 1);
  selId = 0;
  checklist = { cardId: 0, status: 'ready', error: '', items: [] };
  errs.rename = '';
  errs.item = '';
  const s = session;
  try {
    await api.archiveCard(id);
  } catch (e) {
    if (s === session) {
      const col = cols[f.col];
      col.cards.splice(Math.min(f.index, col.cards.length), 0, f.card);
      errs.archive = msg(e);
    }
  }
  return OK;
}

export async function toggleItem(itemId: number, done: boolean): Promise<Ack> {
  errs.item = '';
  const cid = checklist.cardId;
  const item = checklist.items.find(i => i.id === itemId);
  if (!item || item.adding) return OK;
  const s = session;
  item.done = done;
  bump(cid, 'done', done ? 1 : -1);
  try {
    await api.toggleItem(cid, itemId, done);
  } catch (e) {
    if (s === session) {
      item.done = !done;
      bump(cid, 'done', done ? -1 : 1);
      if (checklist.cardId === cid) errs.item = msg(e);
    }
  }
  return OK;
}

export async function addItemText(text: string): Promise<Ack> {
  errs.item = '';
  const t = text.trim();
  const cid = checklist.cardId;
  if (!cid || checklist.status !== 'ready' || !t) return OK;
  const list = checklist.items;
  const item: ItemRec = { key: newKey(), id: 0, text: t, done: false, adding: true };
  list.push(item);
  bump(cid, 'total', 1);
  const s = session;
  try {
    const r = await api.addItem(cid, t);
    if (s === session) {
      item.id = r.id;
      item.done = r.done;
      item.adding = false;
    }
  } catch (e) {
    if (s === session) {
      const at = list.indexOf(item);
      if (at >= 0) list.splice(at, 1);
      bump(cid, 'total', -1);
      if (checklist.cardId === cid) errs.item = msg(e);
    }
  }
  return OK;
}

export async function loadArchive(gen: number): Promise<Ack> {
  enter(gen);
  const s = session;
  archive = { status: 'loading', error: '', rows: [], restoreError: '' };
  try {
    const rows = await api.fetchArchived();
    if (s === session) {
      archive = {
        status: 'ready',
        error: '',
        rows: rows.map(r => ({ key: newKey(), id: r.id, title: r.title })),
        restoreError: '',
      };
    }
  } catch (e) {
    if (s === session) archive = { status: 'error', error: msg(e), rows: [], restoreError: '' };
  }
  return OK;
}

export async function restoreRow(id: number): Promise<Ack> {
  archive.restoreError = '';
  const i = archive.rows.findIndex(r => r.id === id);
  if (i < 0) return OK;
  const [row] = archive.rows.splice(i, 1);
  const s = session;
  try {
    await api.restoreCard(id);
  } catch (e) {
    if (s === session) {
      archive.rows.splice(Math.min(i, archive.rows.length), 0, row);
      archive.restoreError = msg(e);
    }
  }
  return OK;
}

type CardView = {
  key: string;
  id: number;
  title: string;
  done: number;
  total: number;
  adding: boolean;
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  leftOff: boolean;
  rightOff: boolean;
};
type ColView = { status: string; error: string; cards: CardView[] };

export function snapshot() {
  const full = cols.doing.cards.length >= WIP;
  const view = (col: Col): ColView => {
    const st = cols[col];
    const n = st.cards.length;
    const i0 = COLS.indexOf(col);
    const ready = (c: Col): boolean => cols[c].status === 'ready';
    const canRight = i0 < COLS.length - 1 && ready(COLS[i0 + 1]);
    const canLeft = i0 > 0 && ready(COLS[i0 - 1]);
    return {
      status: st.status,
      error: st.error,
      cards: st.cards.map((c, i) => {
        const live = !c.adding;
        return {
          key: c.key,
          id: c.id,
          title: c.title,
          done: c.done,
          total: c.total,
          adding: c.adding,
          left: live && canLeft,
          right: live && canRight,
          up: live && i > 0 && !st.cards[i - 1].adding,
          down: live && i < n - 1 && !st.cards[i + 1].adding,
          leftOff: col === 'done' && full,
          rightOff: col === 'todo' && full,
        };
      }),
    };
  };
  const sel = selId ? locate(selId) : undefined;
  const items = checklist.items.map(i => ({ key: i.key, id: i.id, text: i.text, done: i.done, adding: i.adding }));
  return {
    todo: view('todo'),
    doing: view('doing'),
    done: view('done'),
    selId: sel ? selId : 0,
    selTitle: sel ? sel.card.title : '',
    selCol: sel ? LABEL[sel.col] : '',
    moveError: errs.move,
    addError: errs.add,
    renameError: errs.rename,
    archiveError: errs.archive,
    itemError: errs.item,
    checklist: {
      status: checklist.status,
      error: checklist.error,
      items,
      done: items.filter(i => i.done).length,
      total: items.length,
    },
    archive: {
      status: archive.status,
      error: archive.error,
      rows: archive.rows.map(r => ({ key: r.key, id: r.id, title: r.title })),
      restoreError: archive.restoreError,
    },
  };
}
