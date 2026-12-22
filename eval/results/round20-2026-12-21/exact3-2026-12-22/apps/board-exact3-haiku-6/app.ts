import * as api from './src/api.js';

// The board's model lives here, in module state. app.contract calls each write
// twice, in one action: first the write itself (which applies its change at once,
// so the screen redraws), then `settleOp` (which waits for the server's answer,
// so the screen redraws again, and undoes the change if the server declined).

type Col = 'todo' | 'doing' | 'done';

const COLS: Col[] = ['todo', 'doing', 'done'];
const NAME: Record<Col, string> = { todo: 'To do', doing: 'Doing', done: 'Done' };
const WIP = 3;

export interface Ack { ok: boolean }

interface Card { key: string; id: number; title: string; done: number; total: number; adding: boolean; col: Col }
interface ColState { status: 'loading' | 'ok' | 'error'; error: string; cards: Card[] }
interface Item { key: string; id: number; text: string; done: boolean; adding: boolean }
interface Checklist { status: 'loading' | 'ok' | 'error'; error: string; items: Item[] }
interface Archived { id: number; title: string }
interface ArchState { status: 'loading' | 'ok' | 'error'; error: string; items: Archived[] }

export interface CardView {
  rowKey: string; id: number; label: string;
  canLeft: boolean; canRight: boolean; canUp: boolean; canDown: boolean;
  leftOff: boolean; rightOff: boolean;
}
export interface ColumnView { col: string; heading: string; status: string; errorText: string; cards: CardView[] }
export interface ItemView { rowKey: string; id: number; label: string; canToggle: boolean }
export interface ArchivedView { id: number; label: string }
export interface Board {
  page: string; hasSel: boolean;
  todo: ColumnView; doing: ColumnView; done: ColumnView;
  moveError: string; addError: string;
  detailTitle: string; detailColumn: string;
  renameError: string; itemError: string; archiveError: string;
  checkStatus: string; checkText: string; items: ItemView[]; progress: string;
  archStatus: string; archText: string; archived: ArchivedView[]; restoreError: string;
}

const ok = (): Ack => ({ ok: true });
const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e));
let seq = 0;
const nextKey = (): string => `k${++seq}`;

function freshCols(): Record<Col, ColState> {
  return {
    todo: { status: 'loading', error: '', cards: [] },
    doing: { status: 'loading', error: '', cards: [] },
    done: { status: 'loading', error: '', cards: [] },
  };
}

// `session` changes whenever a page is opened, so a reply that comes back for
// a page the person has already left is dropped.
let session = 0;
let page: 'board' | 'archive' = 'board';
let cols = freshCols();
let selectedId: number | null = null;
let check: Checklist = { status: 'loading', error: '', items: [] };
let arch: ArchState = { status: 'loading', error: '', items: [] };
let moveError = '';
let addError = '';
let renameError = '';
let itemError = '';
let archiveError = '';
let restoreError = '';

// Each write queues its body here; settleOp takes the oldest one in turn.
const queue: Promise<void>[] = [];
function launch(body: () => Promise<void>): Ack {
  queue.push(body().catch(() => {}));
  return ok();
}
export async function settleOp(): Promise<Ack> {
  const p = queue.shift();
  if (p) await p;
  return ok();
}

function locate(id: number): { card: Card; col: Col; index: number } | undefined {
  for (const col of COLS) {
    const index = cols[col].cards.findIndex(c => !c.adding && c.id === id);
    if (index >= 0) return { card: cols[col].cards[index], col, index };
  }
  return undefined;
}

function removeCard(card: Card): void {
  for (const col of COLS) cols[col].cards = cols[col].cards.filter(c => c !== card);
}

function insertCard(card: Card, col: Col, index: number): void {
  const list = cols[col].cards.slice();
  list.splice(Math.max(0, Math.min(index, list.length)), 0, card);
  cols[col].cards = list;
  card.col = col;
}

function recount(cardId: number, items: Item[]): void {
  const found = locate(cardId);
  if (!found) return;
  found.card.total = items.length;
  found.card.done = items.filter(i => i.done && !i.adding).length;
}

function cardView(c: Card, i: number, list: Card[], col: Col, doingFull: boolean): CardView {
  const live = !c.adding;
  const above = list[i - 1];
  const below = list[i + 1];
  return {
    rowKey: c.key,
    id: c.id,
    label: c.adding ? `${c.title} (adding…)` : `#${c.id} ${c.title} · ${c.done}/${c.total}`,
    canLeft: live && col !== 'todo',
    canRight: live && col !== 'done',
    canUp: live && above !== undefined && !above.adding,
    canDown: live && below !== undefined && !below.adding,
    leftOff: col === 'done' && doingFull,
    rightOff: col === 'todo' && doingFull,
  };
}

function columnView(col: Col, doingFull: boolean): ColumnView {
  const s = cols[col];
  return {
    col,
    heading: s.status === 'ok' ? `${NAME[col]} (${s.cards.length})` : NAME[col],
    status: s.status,
    errorText: `error: ${s.error}`,
    cards: s.cards.map((c, i, list) => cardView(c, i, list, col, doingFull)),
  };
}

// The whole screen, read by app.contract through `resource board`.
export function snap(_version: number): Board {
  const doingFull = cols.doing.cards.length >= WIP;
  const found = selectedId === null ? undefined : locate(selectedId);
  return {
    page,
    hasSel: selectedId !== null,
    todo: columnView('todo', doingFull),
    doing: columnView('doing', doingFull),
    done: columnView('done', doingFull),
    moveError,
    addError,
    detailTitle: found ? `#${found.card.id} ${found.card.title}` : '',
    detailColumn: found ? `in ${NAME[found.col]}` : '',
    renameError,
    itemError,
    archiveError,
    checkStatus: check.status,
    checkText: check.status === 'loading' ? 'loading checklist' : check.status === 'error' ? `checklist error: ${check.error}` : '',
    items: check.items.map(it => ({
      rowKey: it.key,
      id: it.id,
      label: it.adding ? `[ ] ${it.text} (adding…)` : `${it.done ? '[x]' : '[ ]'} ${it.text}`,
      canToggle: !it.adding,
    })),
    progress: check.status === 'ok' ? `${check.items.filter(i => i.done && !i.adding).length}/${check.items.length} done` : '',
    archStatus: arch.status,
    archText: arch.status === 'loading' ? 'loading archive' : arch.status === 'error' ? `archive error: ${arch.error}` : '',
    archived: arch.items.map(a => ({ id: a.id, label: `#${a.id} ${a.title}` })),
    restoreError,
  };
}

// Opening the board starts it fresh: nothing selected, every column loading.
// app.contract then asks each column with loadColOp.
export function openBoardOp(): Ack {
  return launch(async () => {
    session++;
    page = 'board';
    cols = freshCols();
    selectedId = null;
    check = { status: 'loading', error: '', items: [] };
    moveError = '';
    addError = '';
    renameError = '';
    itemError = '';
    archiveError = '';
  });
}

export function loadColOp(col: string): Ack {
  return launch(async () => {
    const c = col as Col;
    const s = session;
    cols[c] = { status: 'loading', error: '', cards: [] };
    try {
      const rows = await api.fetchCards(c);
      if (s === session) {
        cols[c] = {
          status: 'ok',
          error: '',
          cards: rows.map(r => ({ key: `c${r.id}`, id: r.id, title: r.title, done: r.done, total: r.total, adding: false, col: c })),
        };
      }
    } catch (e) {
      if (s === session) cols[c] = { status: 'error', error: msg(e), cards: [] };
    }
  });
}

export function openArchiveOp(): Ack {
  return launch(async () => {
    session++;
    page = 'archive';
    arch = { status: 'loading', error: '', items: [] };
    restoreError = '';
    const s = session;
    try {
      const rows = await api.fetchArchived();
      if (s === session) arch = { status: 'ok', error: '', items: rows.map(r => ({ id: r.id, title: r.title })) };
    } catch (e) {
      if (s === session) arch = { status: 'error', error: msg(e), items: [] };
    }
  });
}

export function selectOp(id: number): Ack {
  return launch(async () => {
    if (!locate(id)) return;
    const s = session;
    selectedId = id;
    renameError = '';
    itemError = '';
    check = { status: 'loading', error: '', items: [] };
    try {
      const rows = await api.fetchChecklist(id);
      if (s === session && selectedId === id) {
        check = {
          status: 'ok',
          error: '',
          items: rows.map(r => ({ key: `i${r.id}`, id: r.id, text: r.text, done: r.done, adding: false })),
        };
      }
    } catch (e) {
      if (s === session && selectedId === id) check = { status: 'error', error: msg(e), items: [] };
    }
  });
}

export function moveOp(id: number, dir: string): Ack {
  return launch(async () => {
    moveError = '';
    const found = locate(id);
    if (!found) return;
    const { card, col, index } = found;
    const list = cols[col].cards;
    let to: Col = col;
    let at = index;
    if (dir === 'left' || dir === 'right') {
      const ni = COLS.indexOf(col) + (dir === 'left' ? -1 : 1);
      if (ni < 0 || ni >= COLS.length) return;
      to = COLS[ni];
      if (to === 'doing' && cols.doing.cards.length >= WIP) return;
      at = cols[to].cards.length;
    } else if (dir === 'up') {
      if (index === 0 || list[index - 1].adding) return;
      at = index - 1;
    } else {
      if (index >= list.length - 1 || list[index + 1].adding) return;
      at = index + 1;
    }
    const s = session;
    removeCard(card);
    insertCard(card, to, at);
    try {
      await api.moveCard(id, to, at);
    } catch (e) {
      if (s === session) {
        removeCard(card);
        insertCard(card, col, index);
        moveError = `move error: ${msg(e)}`;
      }
    }
  });
}

export function addOp(title: string): Ack {
  return launch(async () => {
    addError = '';
    const card: Card = { key: nextKey(), id: 0, title, done: 0, total: 0, adding: true, col: 'todo' };
    insertCard(card, 'todo', cols.todo.cards.length);
    const s = session;
    try {
      const r = await api.addCard('todo', title);
      if (s === session) {
        card.id = r.id;
        card.adding = false;
      }
    } catch (e) {
      if (s === session) {
        removeCard(card);
        addError = `add error: ${msg(e)}`;
      }
    }
  });
}

export function renameOp(title: string): Ack {
  return launch(async () => {
    if (selectedId === null) return;
    const found = locate(selectedId);
    if (!found) return;
    renameError = '';
    const { card } = found;
    const old = card.title;
    const id = card.id;
    const s = session;
    card.title = title;
    try {
      await api.renameCard(id, title);
    } catch (e) {
      if (s === session) {
        card.title = old;
        if (selectedId === id) renameError = `rename error: ${msg(e)}`;
      }
    }
  });
}

export function archiveOp(): Ack {
  return launch(async () => {
    if (selectedId === null) return;
    const found = locate(selectedId);
    if (!found) return;
    const { card, col, index } = found;
    const s = session;
    archiveError = '';
    renameError = '';
    itemError = '';
    removeCard(card);
    selectedId = null;
    check = { status: 'loading', error: '', items: [] };
    try {
      await api.archiveCard(card.id);
    } catch (e) {
      if (s === session) {
        insertCard(card, col, index);
        archiveError = `archive error: ${msg(e)}`;
      }
    }
  });
}

export function toggleOp(itemId: number): Ack {
  return launch(async () => {
    if (selectedId === null || check.status !== 'ok') return;
    const cardId = selectedId;
    const items = check.items;
    const item = items.find(i => i.id === itemId && !i.adding);
    if (!item) return;
    const s = session;
    itemError = '';
    const before = item.done;
    item.done = !before;
    recount(cardId, items);
    try {
      await api.toggleItem(cardId, itemId, item.done);
    } catch (e) {
      if (s === session) {
        item.done = before;
        recount(cardId, items);
        if (selectedId === cardId) itemError = `item error: ${msg(e)}`;
      }
    }
  });
}

export function addItemOp(text: string): Ack {
  return launch(async () => {
    if (selectedId === null || check.status !== 'ok') return;
    const cardId = selectedId;
    const mine = check;
    const s = session;
    itemError = '';
    const item: Item = { key: nextKey(), id: 0, text, done: false, adding: true };
    mine.items = [...mine.items, item];
    recount(cardId, mine.items);
    try {
      const r = await api.addItem(cardId, text);
      if (s === session) {
        item.id = r.id;
        item.text = r.text;
        item.done = r.done;
        item.adding = false;
      }
    } catch (e) {
      if (s === session) {
        mine.items = mine.items.filter(i => i !== item);
        recount(cardId, mine.items);
        if (selectedId === cardId) itemError = `item error: ${msg(e)}`;
      }
    }
  });
}

export function restoreOp(id: number): Ack {
  return launch(async () => {
    restoreError = '';
    const idx = arch.items.findIndex(a => a.id === id);
    if (idx < 0) return;
    const row = arch.items[idx];
    const s = session;
    arch.items = arch.items.filter(a => a !== row);
    try {
      await api.restoreCard(id);
    } catch (e) {
      if (s === session) {
        arch.items = [...arch.items.slice(0, idx), row, ...arch.items.slice(idx)];
        restoreError = `restore error: ${msg(e)}`;
      }
    }
  });
}
