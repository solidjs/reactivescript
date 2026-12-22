import * as api from './src/api.js';

// The board's model. The server's answers live in `lists`, `cards`, `checklists` and `archived`. Writes that the
// server has not answered yet are `pending`; the view is the server's answers with the pending writes applied in order.
// A declined write is dropped from `pending`, so the screen goes back to where it was. Contract reads the view through
// `snap()` and re-reads it after every write call (the `step` mutation refreshes it).

type Col = 'todo' | 'doing' | 'done';
type Ack = { ok: boolean };
type Load = { status: 'loading' | 'ok' | 'error'; error: string };
type Row = { id: number; title: string; done: number; total: number };
type Item = { id: number; text: string; done: boolean };
type Pending =
  | { seq: number; kind: 'move'; id: number; col: Col; index: number }
  | { seq: number; kind: 'add'; title: string }
  | { seq: number; kind: 'rename'; id: number; title: string }
  | { seq: number; kind: 'archive'; id: number }
  | { seq: number; kind: 'toggle'; cardId: number; itemId: number; done: boolean }
  | { seq: number; kind: 'additem'; cardId: number; text: string }
  | { seq: number; kind: 'restore'; id: number };

type CardView = {
  rowKey: number;
  id: number;
  col: string;
  label: string;
  adding: boolean;
  canLeft: boolean;
  offLeft: boolean;
  leftTo: string;
  leftAt: number;
  canRight: boolean;
  offRight: boolean;
  rightTo: string;
  rightAt: number;
  canUp: boolean;
  upAt: number;
  canDown: boolean;
  downAt: number;
};
type ColView = { name: string; heading: string; note: string; canRetry: boolean; cards: CardView[] };
type ItemView = { rowKey: number; id: number; label: string; done: boolean; canToggle: boolean };
type ArchView = { rowKey: number; id: number; label: string };
type ViewModel = {
  cols: ColView[];
  moveError: string;
  addError: string;
  archiveError: string;
  selected: boolean;
  selectedId: number;
  detailTitle: string;
  detailWhere: string;
  renameError: string;
  itemError: string;
  checkNote: string;
  items: ItemView[];
  progress: string;
  archNote: string;
  archived: ArchView[];
  restoreError: string;
};

const COLS: Col[] = ['todo', 'doing', 'done'];
const HEAD: Record<Col, string> = { todo: 'To do', doing: 'Doing', done: 'Done' };
const WIP = 3;

const LOADING: Load = { status: 'loading', error: '' };
const LOADED: Load = { status: 'ok', error: '' };

let gen = 0;
let mode: 'board' | 'archive' = 'board';
let selected: number | null = null;
let pending: Pending[] = [];
const lists: Record<Col, number[]> = { todo: [], doing: [], done: [] };
const cards = new Map<number, Row>();
const colLoad: Record<Col, Load> = { todo: LOADING, doing: LOADING, done: LOADING };
const checklists = new Map<number, { load: Load; items: Item[] }>();
let archLoad: Load = LOADING;
let archived: { id: number; title: string }[] = [];
const errs = { move: '', add: '', archive: '', rename: '', item: '', restore: '' };

function ok(): Ack {
  return { ok: true };
}

function msg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function removePending(seq: number): void {
  pending = pending.filter(p => p.seq !== seq);
}

function applyColumn(c: Col, rows: Row[]): void {
  const ids = rows.map(r => r.id);
  for (const r of rows) cards.set(r.id, { id: r.id, title: r.title, done: r.done, total: r.total });
  for (const k of COLS) if (k !== c) lists[k] = lists[k].filter(id => !ids.includes(id));
  lists[c] = ids;
}

function dropFromLists(id: number): void {
  for (const k of COLS) lists[k] = lists[k].filter(x => x !== id);
}

// The checklist of a card as the user sees it (server answer plus pending item writes), or null if not loaded.
function itemsOf(cardId: number): (Item & { adding: boolean })[] | null {
  const cl = checklists.get(cardId);
  if (!cl || cl.load.status !== 'ok') return null;
  let its: (Item & { adding: boolean })[] = cl.items.map(i => ({ ...i, adding: false }));
  for (const p of pending) {
    if (p.kind === 'toggle' && p.cardId === cardId) {
      its = its.map(i => (i.id === p.itemId ? { ...i, done: p.done } : i));
    } else if (p.kind === 'additem' && p.cardId === cardId) {
      its = [...its, { id: -p.seq, text: p.text, done: false, adding: true }];
    }
  }
  return its;
}

function cardView(
  id: number,
  c: Col,
  i: number,
  n: number,
  C: Map<number, Row>,
  L: Record<Col, number[]>,
  doingFull: boolean,
): CardView {
  const row = C.get(id)!;
  if (id < 0) {
    return {
      rowKey: id, id, col: c, label: `${row.title} (adding…)`, adding: true,
      canLeft: false, offLeft: false, leftTo: '', leftAt: 0,
      canRight: false, offRight: false, rightTo: '', rightAt: 0,
      canUp: false, upAt: 0, canDown: false, downAt: 0,
    };
  }
  const its = itemsOf(id);
  const done = its ? its.filter(x => x.done).length : row.done;
  const total = its ? its.length : row.total;
  const ci = COLS.indexOf(c);
  const leftTo = ci > 0 ? COLS[ci - 1] : '';
  const rightTo = ci < COLS.length - 1 ? COLS[ci + 1] : '';
  return {
    rowKey: id,
    id,
    col: c,
    label: `#${id} ${row.title} · ${done}/${total}`,
    adding: false,
    canLeft: leftTo !== '',
    offLeft: leftTo === 'doing' && doingFull,
    leftTo,
    leftAt: leftTo ? L[leftTo as Col].length : 0,
    canRight: rightTo !== '',
    offRight: rightTo === 'doing' && doingFull,
    rightTo,
    rightAt: rightTo ? L[rightTo as Col].length : 0,
    canUp: i > 0,
    upAt: i - 1,
    canDown: i < n - 1,
    downAt: i + 1,
  };
}

// ---- the view -------------------------------------------------------------------------------------------------

export function snap(): ViewModel {
  const L: Record<Col, number[]> = { todo: [...lists.todo], doing: [...lists.doing], done: [...lists.done] };
  const C = new Map(cards);
  for (const p of pending) {
    if (p.kind === 'move') {
      for (const c of COLS) L[c] = L[c].filter(id => id !== p.id);
      L[p.col].splice(Math.min(p.index, L[p.col].length), 0, p.id);
    } else if (p.kind === 'add') {
      C.set(-p.seq, { id: -p.seq, title: p.title, done: 0, total: 0 });
      L.todo.push(-p.seq);
    } else if (p.kind === 'archive') {
      for (const c of COLS) L[c] = L[c].filter(id => id !== p.id);
    } else if (p.kind === 'rename') {
      const row = C.get(p.id);
      if (row) C.set(p.id, { ...row, title: p.title });
    }
  }

  const doingFull = L.doing.length >= WIP;
  const cols: ColView[] = COLS.map(c => {
    const load = colLoad[c];
    const ids = L[c].filter(id => C.has(id));
    const cardsOut = load.status === 'ok' ? ids.map((id, i) => cardView(id, c, i, ids.length, C, L, doingFull)) : [];
    const note = load.status === 'loading' ? 'loading' : load.status === 'error' ? `error: ${load.error}` : '';
    const heading = load.status === 'ok' ? `${HEAD[c]} (${cardsOut.length})` : HEAD[c];
    return { name: c, heading, note, canRetry: load.status === 'error', cards: cardsOut };
  });

  const sel = selected;
  let selOk = false;
  let selectedId = 0;
  let detailTitle = '';
  let detailWhere = '';
  if (sel !== null) {
    const where = COLS.find(c => L[c].includes(sel));
    const row = C.get(sel);
    if (where && row) {
      selOk = true;
      selectedId = sel;
      detailTitle = `#${sel} ${row.title}`;
      detailWhere = `in ${HEAD[where]}`;
    }
  }

  let checkNote = '';
  let items: ItemView[] = [];
  let progress = '';
  if (sel !== null && selOk) {
    const cl = checklists.get(sel);
    if (cl && cl.load.status === 'loading') {
      checkNote = 'loading checklist';
    } else if (cl && cl.load.status === 'error') {
      checkNote = `checklist error: ${cl.load.error}`;
    } else if (cl) {
      const its = itemsOf(sel) ?? [];
      items = its.map(i => ({
        rowKey: i.id,
        id: i.id,
        label: `${i.done ? '[x]' : '[ ]'} ${i.text}${i.adding ? ' (adding…)' : ''}`,
        done: i.done,
        canToggle: !i.adding,
      }));
      progress = `${its.filter(x => x.done).length}/${its.length} done`;
    }
  }

  const archNote = archLoad.status === 'loading' ? 'loading archive'
    : archLoad.status === 'error' ? `archive error: ${archLoad.error}` : '';
  const archRows: ArchView[] = archLoad.status === 'ok'
    ? archived
      .filter(a => !pending.some(p => p.kind === 'restore' && p.id === a.id))
      .map(a => ({ rowKey: a.id, id: a.id, label: `#${a.id} ${a.title}` }))
    : [];

  return {
    cols,
    moveError: errs.move,
    addError: errs.add,
    archiveError: errs.archive,
    selected: selOk,
    selectedId,
    detailTitle,
    detailWhere,
    renameError: errs.rename,
    itemError: errs.item,
    checkNote,
    items,
    progress,
    archNote,
    archived: archRows,
    restoreError: errs.restore,
  };
}

// ---- opening the pages and loading (a stale load, from before the last open, is dropped) ------------------------

export function beginBoard(g: number): Ack {
  gen = g;
  mode = 'board';
  selected = null;
  errs.move = ''; errs.add = ''; errs.archive = ''; errs.rename = ''; errs.item = '';
  for (const c of COLS) colLoad[c] = LOADING;
  return ok();
}

export function startCol(column: string, g: number): Ack {
  if (g === gen) colLoad[column as Col] = LOADING;
  return ok();
}

export async function loadCol(column: string, g: number): Promise<Ack> {
  const c = column as Col;
  try {
    const rows = await api.fetchCards(c);
    if (g === gen) {
      applyColumn(c, rows);
      colLoad[c] = LOADED;
    }
  } catch (e) {
    if (g === gen) colLoad[c] = { status: 'error', error: msg(e) };
  }
  return ok();
}

// Shared-board refresh: keeps what is on screen if it fails, and never overwrites a write that is still out.
export async function pollBoard(g: number): Promise<Ack> {
  if (g !== gen || mode !== 'board' || pending.length > 0) return ok();
  if (COLS.some(c => colLoad[c].status === 'loading')) return ok();
  await Promise.all(COLS.map(async c => {
    try {
      const rows = await api.fetchCards(c);
      if (g === gen && pending.length === 0) {
        applyColumn(c, rows);
        colLoad[c] = LOADED;
      }
    } catch {
      // keep the last answer on screen
    }
  }));
  return ok();
}

export function beginArchive(g: number): Ack {
  gen = g;
  mode = 'archive';
  selected = null;
  archLoad = LOADING;
  errs.restore = '';
  return ok();
}

export async function loadArchive(g: number): Promise<Ack> {
  try {
    const rows = await api.fetchArchived();
    if (g === gen) {
      archived = rows.map(r => ({ id: r.id, title: r.title }));
      archLoad = LOADED;
    }
  } catch (e) {
    if (g === gen) archLoad = { status: 'error', error: msg(e) };
  }
  return ok();
}

// ---- moving: the local part shows the move at once, the wire part sends it and settles it ---------------------

export function localMove(seq: number, id: number, column: string, index: number): Ack {
  errs.move = '';
  pending.push({ seq, kind: 'move', id, col: column as Col, index });
  return ok();
}

export async function wireMove(seq: number, id: number, column: string, index: number): Promise<Ack> {
  const c = column as Col;
  try {
    await api.moveCard(id, c, index);
    dropFromLists(id);
    lists[c].splice(Math.min(index, lists[c].length), 0, id);
  } catch (e) {
    errs.move = `move error: ${msg(e)}`;
  } finally {
    removePending(seq);
  }
  return ok();
}

// ---- adding a card ----------------------------------------------------------------------------------------------

export function localAdd(seq: number, title: string): Ack {
  errs.add = '';
  pending.push({ seq, kind: 'add', title });
  return ok();
}

export async function wireAdd(seq: number, title: string): Promise<Ack> {
  try {
    const row = await api.addCard('todo', title);
    cards.set(row.id, { id: row.id, title: row.title, done: 0, total: 0 });
    lists.todo.push(row.id);
  } catch (e) {
    errs.add = `add error: ${msg(e)}`;
  } finally {
    removePending(seq);
  }
  return ok();
}

// ---- renaming ---------------------------------------------------------------------------------------------------

export function localRename(seq: number, id: number, title: string): Ack {
  errs.rename = '';
  pending.push({ seq, kind: 'rename', id, title });
  return ok();
}

export async function wireRename(seq: number, id: number, title: string): Promise<Ack> {
  try {
    const reply = await api.renameCard(id, title);
    const row = cards.get(id);
    if (row) cards.set(id, { ...row, title: reply.title });
  } catch (e) {
    errs.rename = `rename error: ${msg(e)}`;
  } finally {
    removePending(seq);
  }
  return ok();
}

// ---- archiving --------------------------------------------------------------------------------------------------

export function localArchive(seq: number, id: number): Ack {
  errs.archive = '';
  if (selected === id) selected = null;
  pending.push({ seq, kind: 'archive', id });
  return ok();
}

export async function wireArchive(seq: number, id: number): Promise<Ack> {
  try {
    await api.archiveCard(id);
    dropFromLists(id);
  } catch (e) {
    errs.archive = `archive error: ${msg(e)}`;
  } finally {
    removePending(seq);
  }
  return ok();
}

// ---- the detail: selecting, checklist, items --------------------------------------------------------------------

export function localSelect(id: number): Ack {
  selected = id;
  errs.rename = '';
  errs.item = '';
  checklists.set(id, { load: LOADING, items: [] });
  return ok();
}

export async function loadChecklist(id: number): Promise<Ack> {
  try {
    const items = await api.fetchChecklist(id);
    checklists.set(id, {
      load: LOADED,
      items: items.map(i => ({ id: i.id, text: i.text, done: i.done })),
    });
  } catch (e) {
    checklists.set(id, { load: { status: 'error', error: msg(e) }, items: [] });
  }
  return ok();
}

export function localToggle(seq: number, cardId: number, itemId: number, done: boolean): Ack {
  errs.item = '';
  pending.push({ seq, kind: 'toggle', cardId, itemId, done });
  return ok();
}

export async function wireToggle(seq: number, cardId: number, itemId: number, done: boolean): Promise<Ack> {
  try {
    await api.toggleItem(cardId, itemId, done);
    const cl = checklists.get(cardId);
    if (cl) cl.items = cl.items.map(i => (i.id === itemId ? { ...i, done } : i));
  } catch (e) {
    errs.item = `item error: ${msg(e)}`;
  } finally {
    removePending(seq);
  }
  return ok();
}

export function localAddItem(seq: number, cardId: number, text: string): Ack {
  errs.item = '';
  pending.push({ seq, kind: 'additem', cardId, text });
  return ok();
}

export async function wireAddItem(seq: number, cardId: number, text: string): Promise<Ack> {
  try {
    const item = await api.addItem(cardId, text);
    const cl = checklists.get(cardId);
    if (cl) cl.items.push({ id: item.id, text: item.text, done: item.done });
  } catch (e) {
    errs.item = `item error: ${msg(e)}`;
  } finally {
    removePending(seq);
  }
  return ok();
}

// ---- the archive page: restoring --------------------------------------------------------------------------------

export function localRestore(seq: number, id: number): Ack {
  errs.restore = '';
  pending.push({ seq, kind: 'restore', id });
  return ok();
}

export async function wireRestore(seq: number, id: number): Promise<Ack> {
  try {
    await api.restoreCard(id);
    archived = archived.filter(a => a.id !== id);
  } catch (e) {
    errs.restore = `restore error: ${msg(e)}`;
  } finally {
    removePending(seq);
  }
  return ok();
}
