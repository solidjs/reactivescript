// The board's sources. Each read calls the backend in src/api.js and says which writes it already has: the writes
// whose reply landed before it was asked (`covers`). Each write calls the backend and keeps its outcome here, by its
// send number, for `outcomes` to report. `shownCards`, `shownItems` and `shownArchived` lay the writes still out over
// an answer, so a write shows at once and until an answer has it.
import * as api from './src/api.js';
import type { Column } from './src/api.js';

type Card = { id: number; title: string; done: number; total: number; adding: boolean; key: string };
type Item = { id: number; text: string; done: boolean; adding: boolean; key: string };
type Archived = { id: number; title: string };

/** one write the page sent, as app.contract keeps it */
type Write = {
  n: number; kind: string; visit: number; pick: number;
  id: number; column: string; index: number; title: string; done: number; total: number; flag: boolean;
};
/** a write's outcome: its reply's fields when the server accepted it, else its error */
// `latest` is, for a declined write, the latest send of its kind out when it was declined, and `seq` orders outcomes
type Outcome = { n: number; ok: boolean; message: string; latest: number; seq: number; id: number; column: string; index: number; title: string; done: boolean };

const outcomes = new Map<number, Outcome>();
const kindOf = new Map<number, string>();
const latestOf: Record<string, number> = {};
let seq = 0;

async function write(kind: string, n: number, call: Promise<Partial<Outcome>>): Promise<Outcome> {
  latestOf[kind] = Math.max(latestOf[kind] ?? 0, n);
  kindOf.set(n, kind);
  const base = { n, latest: 0, id: 0, column: '', index: 0, title: '', done: false };
  try {
    const r = await call;
    const o: Outcome = { ...base, id: r.id ?? 0, column: r.column ?? '', index: r.index ?? 0, title: r.title ?? '', done: r.done ?? false, ok: true, message: '', seq: ++seq };
    outcomes.set(n, o);
    return o;
  } catch (e) {
    outcomes.set(n, { ...base, ok: false, message: e instanceof Error ? e.message : String(e), latest: latestOf[kind], seq: ++seq });
    throw e;
  }
}
const landed = () => [...outcomes.keys()];

const card = (c: { id: number; title: string; done: number; total: number }): Card => ({
  id: c.id, title: c.title, done: c.done, total: c.total, adding: false, key: `card-${c.id}`,
});
const item = (i: { id: number; text: string; done: boolean }): Item => ({
  id: i.id, text: i.text, done: i.done, adding: false, key: `item-${i.id}`,
});

export async function fetchCards(column: string, visit: number) {
  const covers = landed();
  return { rows: (await api.fetchCards(column as Column)).map(card), covers, visit };
}
export async function fetchChecklist(id: number, visit: number) {
  const covers = landed();
  return { rows: (await api.fetchChecklist(id)).map(item), covers, visit };
}
export async function fetchArchived(visit: number) {
  const covers = landed();
  return { rows: (await api.fetchArchived()).map((a) => ({ id: a.id, title: a.title })), covers, visit };
}
/** the writes of one kind that have answered, refreshed by each reply of that kind */
export function settled(kind: string, visit: number): Outcome[] {
  return [...outcomes.values()].filter((o) => kindOf.get(o.n) === kind);
}

export const moveCard = (n: number, id: number, column: string, index: number) => write('move', n, api.moveCard(id, column as Column, index));
export const addCard = (n: number, column: string, title: string) => write('add', n, api.addCard(column as Column, title));
export const archiveCard = (n: number, id: number) => write('archive', n, api.archiveCard(id));
export const renameCard = (n: number, id: number, title: string) => write('rename', n, api.renameCard(id, title));
export const toggleItem = (n: number, cardId: number, itemId: number, done: boolean) => write('item', n, api.toggleItem(cardId, itemId, done));
export const addItem = (n: number, cardId: number, text: string) => write('item', n, api.addItem(cardId, text).then((i) => ({ id: i.id, title: i.text, done: i.done })));
export const restoreCard = (n: number, id: number) => write('restore', n, api.restoreCard(id));

/** the writes laid over an answer: this visit's, not declined, and not in the answer already; with their replies */
function out(writes: Write[], done: Outcome[], covers: number[], visit: number) {
  const by = new Map(done.map((o) => [o.n, o]));
  return writes
    .filter((w) => w.visit === visit && !covers.includes(w.n) && by.get(w.n)?.ok !== false)
    .map((w) => ({ w, reply: by.get(w.n) }));
}

/**
 * Puts an entry from the add with send `n` into a list: before the first entry a later add put there (that add was
 * answered first), else at the end, so added entries keep the order their adds started in.
 */
function insertAdded<T>(list: T[], entry: T, n: number, addedBy: Map<T, number>) {
  const at = list.findIndex((e) => (addedBy.get(e) ?? -1) > n);
  list.splice(at < 0 ? list.length : at, 0, entry);
  addedBy.set(entry, n);
}

export function shownCards(column: string, answer: { rows: Card[]; covers: number[]; visit: number }, writes: Write[], done: Outcome[]): Card[] {
  let rows = [...answer.rows];
  const addedBy = new Map<Card, number>();
  const patch = (id: number, f: (c: Card) => Card) => { rows = rows.map((c) => (c.id === id && !c.adding ? f(c) : c)); };
  for (const { w, reply } of out(writes, done, answer.covers, answer.visit)) {
    switch (w.kind) {
      case 'move': {
        const [toColumn, toIndex] = reply ? [reply.column, reply.index] : [w.column, w.index];
        const at = rows.findIndex((c) => c.id === w.id && !c.adding);
        const moving = at >= 0 ? rows.splice(at, 1)[0] : card(w);
        if (toColumn === column) rows.splice(Math.min(toIndex, rows.length), 0, moving);
        break;
      }
      case 'add': {
        if (column !== w.column) break;
        if (reply) {
          if (!rows.some((c) => c.id === reply.id && !c.adding)) insertAdded(rows, card({ id: reply.id, title: reply.title, done: 0, total: 0 }), w.n, addedBy);
        } else {
          insertAdded(rows, { id: 0, title: w.title, done: 0, total: 0, adding: true, key: `adding-${w.n}` }, w.n, addedBy);
        }
        break;
      }
      case 'archive':
        rows = rows.filter((c) => c.adding || c.id !== w.id);
        break;
      case 'rename': {
        const title = reply ? reply.title : w.title;
        patch(w.id, (c) => ({ ...c, title }));
        break;
      }
      case 'toggle': {
        const step = w.flag ? 1 : -1;
        patch(w.id, (c) => ({ ...c, done: Math.max(0, Math.min(c.total, c.done + step)) }));
        break;
      }
      case 'addItem':
        patch(w.id, (c) => ({ ...c, total: c.total + 1 }));
        break;
    }
  }
  return rows;
}
shownCards.pure = true;

export function shownItems(cardId: number, answer: { rows: Item[]; covers: number[]; visit: number }, writes: Write[], done: Outcome[]): Item[] {
  let rows = [...answer.rows];
  const addedBy = new Map<Item, number>();
  for (const { w, reply } of out(writes, done, answer.covers, answer.visit)) {
    if (w.kind === 'toggle' && w.id === cardId) {
      const itemDone = reply ? reply.done : w.flag;
      rows = rows.map((i) => (i.id === w.index && !i.adding ? { ...i, done: itemDone } : i));
    }
    if (w.kind === 'addItem' && w.id === cardId) {
      if (reply) {
        if (!rows.some((i) => i.id === reply.id && !i.adding)) insertAdded(rows, item({ id: reply.id, text: reply.title, done: reply.done }), w.n, addedBy);
      } else {
        insertAdded(rows, { id: 0, text: w.title, done: false, adding: true, key: `adding-${w.n}` }, w.n, addedBy);
      }
    }
  }
  return rows;
}
shownItems.pure = true;

export function shownArchived(answer: { rows: Archived[]; covers: number[]; visit: number }, writes: Write[], done: Outcome[]): Archived[] {
  const gone = out(writes, done, answer.covers, answer.visit).flatMap(({ w }) => (w.kind === 'restore' ? [w.id] : []));
  return answer.rows.filter((a) => !gone.includes(a.id));
}
shownArchived.pure = true;

/**
 * The error each kind of write shows: the last one of its kind the server declined, while no write of its kind has
 * started since, it was sent in this visit, and, for the detail's kinds, its card is still the one selected (`pick`).
 */
export function writeErrors(writes: Write[], done: Outcome[], visit: number, pick: number) {
  const sent = new Map(writes.map((w) => [w.n, w]));
  const shown = (kinds: string[], scoped: boolean) => {
    const mine = writes.filter((w) => kinds.includes(w.kind));
    const failed = done.filter((o) => !o.ok && sent.has(o.n) && kinds.includes(sent.get(o.n)!.kind)).sort((a, b) => a.seq - b.seq).at(-1);
    const w = failed && sent.get(failed.n);
    if (!failed || !w || w.visit !== visit || (scoped && w.pick !== pick)) return '';
    return mine.every((x) => x.n <= failed.latest) ? failed.message : '';
  };
  return {
    move: shown(['move'], false),
    add: shown(['add'], false),
    archive: shown(['archive'], false),
    rename: shown(['rename'], true),
    item: shown(['toggle', 'addItem'], true),
    restore: shown(['restore'], false),
  };
}
writeErrors.pure = true;
