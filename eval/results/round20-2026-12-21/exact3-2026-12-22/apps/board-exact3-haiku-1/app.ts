import * as api from './src/api.js';

// Sources for the sprint board. Contract keeps the screen's state: the log `ops`
// of every write made on this page, and the reply `sent` of each write as it
// lands. These functions read the server, remember each write's answer by its
// sequence number, and lay the board out from the server's answers and the log.

type Col = 'todo' | 'doing' | 'done';
const COLS: Col[] = ['todo', 'doing', 'done'];
const WIP_LIMIT = 3;

type ColumnLoad = { ok: boolean; error: string; cards: { id: number; title: string; done: number; total: number }[] };
type ChecklistLoad = { ok: boolean; error: string; items: { id: number; text: string; done: boolean }[] };
type ArchiveLoad = { ok: boolean; error: string; cards: { id: number; title: string }[] };
type Op = { seq: number; kind: string; id: number; num: number; col: string; text: string; done: boolean };
type Reply = { seq: number; ok: boolean; error: string; id: number };
type Decline = { kind: string; seq: number; msg: string };
type Shown = {
  ck: string; id: number; title: string; done: number; total: number; col: string; adding: boolean;
  lcol: string; lidx: number; lblock: boolean; rcol: string; ridx: number; rblock: boolean; uidx: number; didx: number;
};
type Board = { todo: Shown[]; doing: Shown[]; done: Shown[]; errs: Decline[] };
type Row = { ck: string; id: number; text: string; done: boolean; adding: boolean };

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// The server's answer to each write on this page, by the write's sequence number.
// A write with no answer yet is still in the air.
const results = new Map<number, Reply>();

// A write is in effect unless the server declined it.
const applied = (op: Op): boolean => { const r = results.get(op.seq); return !r || r.ok; };

const PREFIX: Record<string, string> = {
  move: 'move', add: 'add', rename: 'rename', archive: 'archive', restore: 'restore', toggle: 'item', additem: 'item',
};
const GROUP = (kind: string): string => PREFIX[kind] ?? kind;

export async function loadColumn(column: string): Promise<ColumnLoad> {
  try {
    return { ok: true, error: '', cards: await api.fetchCards(column as Col) };
  } catch (e) {
    return { ok: false, error: messageOf(e), cards: [] };
  }
}

export async function loadChecklist(id: number): Promise<ChecklistLoad> {
  try {
    return { ok: true, error: '', items: await api.fetchChecklist(id) };
  } catch (e) {
    return { ok: false, error: messageOf(e), items: [] };
  }
}

export async function loadArchive(): Promise<ArchiveLoad> {
  try {
    return { ok: true, error: '', cards: await api.fetchArchived() };
  } catch (e) {
    return { ok: false, error: messageOf(e), cards: [] };
  }
}

// One write to the server. It never rejects: a decline comes back as ok false
// with the server's message, so the answer always reaches the screen.
export async function runWrite(seq: number, kind: string, id: number, num: number, column: string, text: string, done: boolean): Promise<Reply> {
  let reply: Reply;
  try {
    switch (kind) {
      case 'move': reply = { seq, ok: true, error: '', id: (await api.moveCard(id, column as Col, num)).id }; break;
      case 'archive': await api.archiveCard(id); reply = { seq, ok: true, error: '', id }; break;
      case 'rename': await api.renameCard(id, text); reply = { seq, ok: true, error: '', id }; break;
      case 'add': reply = { seq, ok: true, error: '', id: (await api.addCard('todo', text)).id }; break;
      case 'toggle': await api.toggleItem(id, num, done); reply = { seq, ok: true, error: '', id: num }; break;
      case 'additem': reply = { seq, ok: true, error: '', id: (await api.addItem(id, text)).id }; break;
      case 'restore': await api.restoreCard(id); reply = { seq, ok: true, error: '', id }; break;
      default: throw new Error(`unknown write ${kind}`);
    }
  } catch (e) {
    reply = { seq, ok: false, error: messageOf(e), id: 0 };
  }
  results.set(seq, reply);
  return reply;
}

// Forget the answers of writes the screen no longer holds.
function forget(ops: Op[]) {
  for (const seq of [...results.keys()]) {
    if (!ops.some(o => o.seq === seq)) results.delete(seq);
  }
}

function declines(ops: Op[]): Decline[] {
  const out: Decline[] = [];
  for (const op of ops) {
    const r = results.get(op.seq);
    if (r && !r.ok) out.push({ kind: GROUP(op.kind), seq: op.seq, msg: `${GROUP(op.kind)} error: ${r.error}` });
  }
  return out;
}

function shownCard(ck: string, id: number, title: string, done: number, total: number, col: string, adding: boolean): Shown {
  return { ck, id, title, done, total, col, adding, lcol: '', lidx: -1, lblock: false, rcol: '', ridx: -1, rblock: false, uidx: -1, didx: -1 };
}

// The board: each column's server answer with the writes in effect applied in order.
// `sent` is the latest reply; it is an argument so the board is laid out again when a reply lands.
export function layoutBoard(todo: ColumnLoad, doing: ColumnLoad, done: ColumnLoad, ops: Op[], sent: number): Board {
  forget(ops);
  const cols: Record<Col, Shown[]> = { todo: [], doing: [], done: [] };
  const loads: [Col, ColumnLoad][] = [['todo', todo], ['doing', doing], ['done', done]];
  for (const [col, load] of loads) {
    for (const c of load.cards) cols[col].push(shownCard(`c${c.id}`, c.id, c.title, c.done, c.total, col, false));
  }
  const locate = (id: number) => {
    for (const col of COLS) {
      const i = cols[col].findIndex(c => c.id === id && !c.adding);
      if (i >= 0) return { col, i };
    }
    return undefined;
  };
  const take = (id: number) => {
    const at = locate(id);
    return at ? cols[at.col].splice(at.i, 1)[0] : undefined;
  };
  for (const op of ops) {
    if (!applied(op)) continue;
    const r = results.get(op.seq);
    switch (op.kind) {
      case 'move': {
        const c = take(op.id);
        if (c) {
          c.col = op.col;
          const list = cols[op.col as Col];
          list.splice(Math.min(op.num, list.length), 0, c);
        }
        break;
      }
      case 'archive': take(op.id); break;
      case 'rename': {
        const at = locate(op.id);
        if (at) cols[at.col][at.i].title = op.text;
        break;
      }
      case 'add':
        cols.todo.push(shownCard(`a${op.seq}`, r ? r.id : 0, op.text, 0, 0, 'todo', !r));
        break;
      case 'toggle': {
        const at = locate(op.id);
        if (at) cols[at.col][at.i].done += op.done ? 1 : -1;
        break;
      }
      case 'additem': {
        const at = locate(op.id);
        if (at) cols[at.col][at.i].total += 1;
        break;
      }
    }
  }
  // Where each card's buttons send it. A card being added has none.
  const full = cols.doing.length >= WIP_LIMIT;
  for (const col of COLS) {
    const list = cols[col];
    const prev = col === 'doing' ? 'todo' : col === 'done' ? 'doing' : '';
    const next = col === 'todo' ? 'doing' : col === 'doing' ? 'done' : '';
    list.forEach((c, i) => {
      if (c.adding) return;
      if (prev) { c.lcol = prev; c.lidx = cols[prev as Col].length; c.lblock = prev === 'doing' && full; }
      if (next) { c.rcol = next; c.ridx = cols[next as Col].length; c.rblock = next === 'doing' && full; }
      c.uidx = i > 0 ? i - 1 : -1;
      c.didx = i < list.length - 1 ? i + 1 : -1;
    });
  }
  return { todo: cols.todo, doing: cols.doing, done: cols.done, errs: declines(ops) };
}

// The selected card's checklist with its toggles and added items applied.
export function layoutItems(load: ChecklistLoad, ops: Op[], cardId: number, sent: number): Row[] {
  const rows: Row[] = load.items.map(i => ({ ck: `i${i.id}`, id: i.id, text: i.text, done: i.done, adding: false }));
  for (const op of ops) {
    if (op.id !== cardId || !applied(op)) continue;
    const r = results.get(op.seq);
    if (op.kind === 'toggle') {
      const row = rows.find(x => x.id === op.num);
      if (row) row.done = op.done;
    } else if (op.kind === 'additem') {
      const id = r ? r.id : 0;
      if (r && rows.some(x => x.id === id)) continue;
      rows.push({ ck: `n${op.seq}`, id, text: op.text, done: false, adding: !r });
    }
  }
  return rows;
}

// The archive page: the server's list without the cards whose restore is in effect.
export function layoutArchive(load: ArchiveLoad, ops: Op[], sent: number): { id: number; title: string }[] {
  return load.cards.filter(c => !ops.some(o => o.kind === 'restore' && o.id === c.id && applied(o)));
}
