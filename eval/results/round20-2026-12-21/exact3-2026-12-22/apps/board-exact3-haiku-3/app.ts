import * as api from './src/api.js';

// The board's model and its rules. The model lives here, in module state, for
// as long as the page is open. Each change is made at once and then sent to the
// server; a declined change is undone in the model. Each operation settles only
// after its server call, and the page re-reads the snapshots below when it does,
// so a change shows at once (through the sync request) and again when it settles.

type Column = 'todo' | 'doing' | 'done';

const COLUMNS: Column[] = ['todo', 'doing', 'done'];
const NAME: Record<Column, string> = { todo: 'To do', doing: 'Doing', done: 'Done' };
const WIP_LIMIT = 3;

// The shapes app.contract draws.
interface CardRow {
  key: string;
  id: number;
  label: string;
  selected: boolean;
  showLeft: boolean;
  showRight: boolean;
  offLeft: boolean;
  offRight: boolean;
  showUp: boolean;
  showDown: boolean;
}
interface ColView { name: string; heading: string; status: string; error: string; cards: CardRow[]; }
interface ItemRow { key: string; id: number; label: string; pending: boolean; }
interface DetailView {
  selected: boolean;
  heading: string;
  where: string;
  checklistNote: string;
  items: ItemRow[];
  progress: string;
  renameError: string;
  itemError: string;
}
interface BoardView {
  cols: ColView[];
  moveError: string;
  addError: string;
  archiveError: string;
  detail: DetailView;
}
interface ArchiveRowView { key: string; id: number; label: string; }
interface ArchiveView { status: string; error: string; restoreError: string; rows: ArchiveRowView[]; }

// The model behind the board page. A null id marks a card or item still being added.
type Status = 'loading' | 'ok' | 'error';
interface Card { key: string; id: number | null; title: string; done: number; total: number; }
interface Item { key: string; id: number | null; text: string; done: boolean; }
interface ColState { status: Status; error: string; cards: Card[]; }
interface Checklist { cardId: number; status: Status; error: string; items: Item[]; }
interface Board {
  seq: number;
  cols: Record<Column, ColState>;
  selected: number | null;
  checklist: Checklist | null;
  moveError: string;
  addError: string;
  archiveError: string;
  renameError: string;
  itemError: string;
}

// The model behind the archive page.
interface ArchRow { key: string; id: number; title: string; }
interface Archive {
  status: Status;
  error: string;
  rows: ArchRow[];
  restoreError: string;
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const ack = (): { ok: boolean } => ({ ok: true });
const emptyCol = (): ColState => ({ status: 'loading', error: '', cards: [] });

function newBoard(): Board {
  return {
    seq: 0,
    cols: { todo: emptyCol(), doing: emptyCol(), done: emptyCol() },
    selected: null,
    checklist: null,
    moveError: '',
    addError: '',
    archiveError: '',
    renameError: '',
    itemError: '',
  };
}

let board: Board = newBoard();
let archive: Archive = { status: 'loading', error: '', rows: [], restoreError: '' };

function neighbour(col: Column, step: number): Column | null {
  const i = COLUMNS.indexOf(col) + step;
  return i >= 0 && i < COLUMNS.length ? COLUMNS[i] : null;
}

function locate(m: Board, id: number): { card: Card; column: Column; index: number } | null {
  for (const column of COLUMNS) {
    const index = m.cols[column].cards.findIndex(c => c.id === id);
    if (index >= 0) return { card: m.cols[column].cards[index], column, index };
  }
  return null;
}

// ---- views ----

function cardRow(m: Board, col: Column, i: number): CardRow {
  const cards = m.cols[col].cards;
  const c = cards[i];
  const pending = c.id === null;
  const left = neighbour(col, -1);
  const right = neighbour(col, 1);
  const doingFull = m.cols.doing.cards.length >= WIP_LIMIT;
  return {
    key: c.key,
    id: c.id ?? 0,
    label: pending ? `${c.title} (adding…)` : `#${c.id} ${c.title} · ${c.done}/${c.total}`,
    selected: c.id !== null && c.id === m.selected,
    showLeft: !pending && left !== null,
    showRight: !pending && right !== null,
    offLeft: left === 'doing' && doingFull,
    offRight: right === 'doing' && doingFull,
    showUp: !pending && i > 0,
    showDown: !pending && i < cards.length - 1,
  };
}

function colView(m: Board, col: Column): ColView {
  const st = m.cols[col];
  return {
    name: col,
    heading: st.status === 'ok' ? `${NAME[col]} (${st.cards.length})` : NAME[col],
    status: st.status,
    error: st.status === 'error' ? `error: ${st.error}` : '',
    cards: st.cards.map((_, i) => cardRow(m, col, i)),
  };
}

function itemRow(it: Item): ItemRow {
  const pending = it.id === null;
  return {
    key: it.key,
    id: it.id ?? 0,
    label: `[${it.done ? 'x' : ' '}] ${it.text}${pending ? ' (adding…)' : ''}`,
    pending,
  };
}

function detailView(m: Board): DetailView {
  const found = m.selected === null ? null : locate(m, m.selected);
  if (!found || found.card.id === null) {
    return {
      selected: false, heading: '', where: '', checklistNote: '', items: [], progress: '',
      renameError: m.renameError, itemError: m.itemError,
    };
  }
  const cl = m.checklist && m.checklist.cardId === found.card.id ? m.checklist : null;
  const status: Status = cl ? cl.status : 'loading';
  const items = cl && cl.status === 'ok' ? cl.items : [];
  const doneCount = items.filter(i => i.done).length;
  return {
    selected: true,
    heading: `#${found.card.id} ${found.card.title}`,
    where: `in ${NAME[found.column]}`,
    checklistNote: status === 'loading' ? 'loading checklist'
      : status === 'error' && cl ? `checklist error: ${cl.error}` : '',
    items: items.map(itemRow),
    progress: status === 'ok' ? `${doneCount}/${items.length} done` : '',
    renameError: m.renameError,
    itemError: m.itemError,
  };
}

function boardView(m: Board): BoardView {
  return {
    cols: COLUMNS.map(col => colView(m, col)),
    moveError: m.moveError,
    addError: m.addError,
    archiveError: m.archiveError,
    detail: detailView(m),
  };
}

function archiveView(a: Archive): ArchiveView {
  return {
    status: a.status,
    error: a.status === 'error' ? `archive error: ${a.error}` : '',
    restoreError: a.restoreError,
    rows: a.rows.map(r => ({ key: r.key, id: r.id, label: `#${r.id} ${r.title}` })),
  };
}

export function boardSnap(): BoardView {
  return boardView(board);
}

export function archiveSnap(): ArchiveView {
  return archiveView(archive);
}

// ---- the board page ----

async function loadColumn(m: Board, col: Column): Promise<void> {
  m.cols[col] = emptyCol();
  try {
    const rows = await api.fetchCards(col);
    m.cols[col] = {
      status: 'ok',
      error: '',
      cards: rows.map(r => ({ key: `c${r.id}`, id: r.id, title: r.title, done: r.done, total: r.total })),
    };
  } catch (e) {
    m.cols[col] = { status: 'error', error: message(e), cards: [] };
  }
}

async function moveCard(m: Board, id: number, dir: string): Promise<void> {
  m.moveError = '';
  const at = locate(m, id);
  if (!at) return;
  let to: Column = at.column;
  let index = at.index;
  if (dir === 'left' || dir === 'right') {
    const next = neighbour(at.column, dir === 'left' ? -1 : 1);
    if (next === null) return;
    to = next;
    index = m.cols[next].cards.length;
  } else if (dir === 'up' && at.index > 0) {
    index = at.index - 1;
  } else if (dir === 'down' && at.index < m.cols[at.column].cards.length - 1) {
    index = at.index + 1;
  } else {
    return;
  }
  if (m.cols[at.column].status !== 'ok' || m.cols[to].status !== 'ok') return;
  if (to !== at.column && to === 'doing' && m.cols.doing.cards.length >= WIP_LIMIT) return;

  const card = at.card;
  m.cols[at.column].cards.splice(at.index, 1);
  m.cols[to].cards.splice(index, 0, card);
  try {
    await api.moveCard(id, to, index);
  } catch (e) {
    // Put the card back only if it is still on the board (it may have been archived meanwhile).
    const now = locate(m, id);
    if (now) {
      m.cols[now.column].cards.splice(now.index, 1);
      const back = m.cols[at.column];
      if (back.status === 'ok') back.cards.splice(Math.min(at.index, back.cards.length), 0, card);
    }
    m.moveError = `move error: ${message(e)}`;
  }
}

async function addCard(m: Board, raw: string): Promise<void> {
  const title = raw.trim();
  m.addError = '';
  if (title === '' || m.cols.todo.status !== 'ok') return;
  const card: Card = { key: `n${++m.seq}`, id: null, title, done: 0, total: 0 };
  m.cols.todo.cards.push(card);
  try {
    const res = await api.addCard('todo', title);
    card.id = res.id;
    card.key = `c${res.id}`;
  } catch (e) {
    const i = m.cols.todo.cards.indexOf(card);
    if (i >= 0) m.cols.todo.cards.splice(i, 1);
    m.addError = `add error: ${message(e)}`;
  }
}

async function renameCard(m: Board, raw: string): Promise<void> {
  const title = raw.trim();
  m.renameError = '';
  const id = m.selected;
  if (id === null || title === '') return;
  const at = locate(m, id);
  if (!at) return;
  const previous = at.card.title;
  at.card.title = title;
  try {
    await api.renameCard(id, title);
  } catch (e) {
    at.card.title = previous;
    if (m.selected === id) m.renameError = `rename error: ${message(e)}`;
  }
}

async function archiveSelected(m: Board): Promise<void> {
  const id = m.selected;
  m.archiveError = '';
  if (id === null) return;
  const at = locate(m, id);
  if (!at) return;
  m.cols[at.column].cards.splice(at.index, 1);
  m.selected = null;
  m.checklist = null;
  m.renameError = '';
  m.itemError = '';
  try {
    await api.archiveCard(id);
  } catch (e) {
    const back = m.cols[at.column];
    if (back.status === 'ok') back.cards.splice(Math.min(at.index, back.cards.length), 0, at.card);
    m.archiveError = `archive error: ${message(e)}`;
  }
}

async function selectCard(m: Board, id: number): Promise<void> {
  if (m.selected === id || !locate(m, id)) return;
  m.selected = id;
  m.renameError = '';
  m.itemError = '';
  m.checklist = { cardId: id, status: 'loading', error: '', items: [] };
  try {
    const rows = await api.fetchChecklist(id);
    if (m.selected !== id) return;
    m.checklist = {
      cardId: id,
      status: 'ok',
      error: '',
      items: rows.map(r => ({ key: `i${r.id}`, id: r.id, text: r.text, done: r.done })),
    };
  } catch (e) {
    if (m.selected !== id) return;
    m.checklist = { cardId: id, status: 'error', error: message(e), items: [] };
  }
}

async function toggleItem(m: Board, itemId: number): Promise<void> {
  m.itemError = '';
  const cl = m.checklist;
  if (!cl || cl.status !== 'ok' || m.selected !== cl.cardId) return;
  const item = cl.items.find(i => i.id === itemId);
  const at = locate(m, cl.cardId);
  if (!item || item.id === null || !at) return;
  const done = !item.done;
  const delta = done ? 1 : -1;
  item.done = done;
  at.card.done += delta;
  try {
    await api.toggleItem(cl.cardId, itemId, done);
  } catch (e) {
    item.done = !done;
    at.card.done -= delta;
    if (m.selected === cl.cardId) m.itemError = `item error: ${message(e)}`;
  }
}

async function addItem(m: Board, raw: string): Promise<void> {
  const text = raw.trim();
  m.itemError = '';
  const cl = m.checklist;
  if (!cl || cl.status !== 'ok' || m.selected !== cl.cardId || text === '') return;
  const cardId = cl.cardId;
  const at = locate(m, cardId);
  if (!at) return;
  const item: Item = { key: `n${++m.seq}`, id: null, text, done: false };
  cl.items.push(item);
  at.card.total += 1;
  try {
    const res = await api.addItem(cardId, text);
    item.id = res.id;
    item.key = `i${res.id}`;
    item.done = res.done;
  } catch (e) {
    const i = cl.items.indexOf(item);
    if (i >= 0) cl.items.splice(i, 1);
    at.card.total -= 1;
    if (m.selected === cardId) m.itemError = `item error: ${message(e)}`;
  }
}

// ---- the archive page ----

async function loadArchive(): Promise<void> {
  const a: Archive = { status: 'loading', error: '', rows: [], restoreError: '' };
  archive = a;
  try {
    const rows = await api.fetchArchived();
    a.status = 'ok';
    a.rows = rows.map(r => ({ key: `r${r.id}`, id: r.id, title: r.title }));
  } catch (e) {
    a.status = 'error';
    a.error = message(e);
  }
}

async function restoreCard(a: Archive, id: number): Promise<void> {
  a.restoreError = '';
  const i = a.rows.findIndex(r => r.id === id);
  if (i < 0) return;
  const [row] = a.rows.splice(i, 1);
  try {
    await api.restoreCard(id);
  } catch (e) {
    a.rows.splice(Math.min(i, a.rows.length), 0, row);
    a.restoreError = `restore error: ${message(e)}`;
  }
}

// ---- the requests the page sends (each one is a parallel mutation) ----

export async function opSync(): Promise<{ ok: boolean }> {
  return ack();
}

export async function opOpenBoard(): Promise<{ ok: boolean }> {
  board = newBoard();
  return ack();
}

export async function opLoad(col: string): Promise<{ ok: boolean }> {
  const column = COLUMNS.find(c => c === col);
  if (column) await loadColumn(board, column);
  return ack();
}

export async function opSelect(id: number): Promise<{ ok: boolean }> {
  await selectCard(board, id);
  return ack();
}

export async function opMove(id: number, dir: string): Promise<{ ok: boolean }> {
  await moveCard(board, id, dir);
  return ack();
}

export async function opAdd(title: string): Promise<{ ok: boolean }> {
  await addCard(board, title);
  return ack();
}

export async function opRename(title: string): Promise<{ ok: boolean }> {
  await renameCard(board, title);
  return ack();
}

export async function opArchive(): Promise<{ ok: boolean }> {
  await archiveSelected(board);
  return ack();
}

export async function opToggle(itemId: number): Promise<{ ok: boolean }> {
  await toggleItem(board, itemId);
  return ack();
}

export async function opAddItem(text: string): Promise<{ ok: boolean }> {
  await addItem(board, text);
  return ack();
}

export async function opLoadArchive(): Promise<{ ok: boolean }> {
  await loadArchive();
  return ack();
}

export async function opRestore(id: number): Promise<{ ok: boolean }> {
  await restoreCard(archive, id);
  return ack();
}
