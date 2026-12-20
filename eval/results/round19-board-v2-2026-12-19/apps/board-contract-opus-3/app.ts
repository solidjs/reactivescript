// Sprint board: the data module. Each source calls the shared backend (src/api.js);
// a write the server declines is answered as a refusal ({ ok: false }) and its
// message recorded for `writeErrors`, so the view can say what went wrong.
// `overlay` lays the writes still out (or answered but not yet re-read) over the
// columns, the checklist and the archive, so each shows at once.
import type { Answer, Args, Overlay, Result, Sources, Write } from './app.contract.d.ts';
import * as api from './src/api.js';

export const grants = '';

type Card = Result<'fetchCards'>[number];
type Item = Result<'fetchChecklist'>[number];
type Archived = Result<'fetchArchived'>[number];
type Ack = Result<'moveCard'>;
type Errs = Result<'writeErrors'>;
type Kind = keyof Errs;
type Column = 'todo' | 'doing' | 'done';

const column = (c: string): Column => (c === 'doing' || c === 'done' ? c : 'todo');
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// The latest declined write of each kind, stamped in the order they arrived.
let arrivals = 0;
const blank = () => ({ at: 0, message: '', card: 0 });
const errors: Errs = { move: blank(), add: blank(), archive: blank(), rename: blank(), item: blank(), restore: blank() };

async function attempt(kind: Kind, card: number, run: () => Promise<number>): Promise<Ack> {
  try {
    return { ok: true, id: await run() };
  } catch (e) {
    arrivals += 1;
    errors[kind] = { at: arrivals, message: message(e), card };
    return { ok: false, id: 0 };
  }
}

// Reads let a rejection through, so the resource fails with its message.
async function read<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    throw new Error(message(e));
  }
}

const sources: Sources = {
  fetchCards: ([col]) => read(async () => (await api.fetchCards(column(col))).map(
    (c): Card => ({ id: c.id, title: c.title, done: c.done, total: c.total, adding: false }))),
  fetchChecklist: ([id]) => read(async () => (await api.fetchChecklist(id)).map(
    (i): Item => ({ id: i.id, text: i.text, done: i.done, adding: false }))),
  fetchArchived: () => read(async () => (await api.fetchArchived()).map(
    (a): Archived => ({ id: a.id, title: a.title }))),
  writeErrors: (): Errs => ({
    move: { ...errors.move }, add: { ...errors.add }, archive: { ...errors.archive },
    rename: { ...errors.rename }, item: { ...errors.item }, restore: { ...errors.restore },
  }),

  moveCard: ([id, to, index]) => attempt('move', id, async () => { await api.moveCard(id, column(to), index); return id; }),
  addCard: ([title]) => attempt('add', 0, async () => (await api.addCard('todo', title)).id),
  renameCard: ([id, title]) => attempt('rename', id, async () => { await api.renameCard(id, title); return id; }),
  archiveCard: ([id]) => attempt('archive', id, async () => { await api.archiveCard(id); return id; }),
  toggleItem: ([cardId, itemId, done]) => attempt('item', cardId, async () => { await api.toggleItem(cardId, itemId, done); return itemId; }),
  addItem: ([cardId, text]) => attempt('item', cardId, async () => (await api.addItem(cardId, text)).id),
  restoreCard: ([id]) => attempt('restore', id, async () => { await api.restoreCard(id); return id; }),
};
export const answer: Answer = (source, args, store, storage, native) => sources[source](args, store, storage, native);

// ---- the overlay ----

const declined = (w: Write): boolean => w.reply !== undefined && !(w.reply as Ack).ok;
/** writes still to show: not declined, and not already in this answer */
const live = (writes: readonly Write[]) => writes.filter((w) => !declined(w) && !w.answered);
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

function overlayColumn(col: Column, answer: Card[], writes: readonly Write[]): Card[] {
  let shown = answer.map((c) => ({ ...c }));
  for (const w of live(writes)) {
    switch (w.source) {
      case 'moveCard': {
        const [id, to, index, title, done, total] = w.args as Args<'moveCard'>;
        const at = shown.findIndex((c) => c.id === id);
        const card: Card = at >= 0 ? shown.splice(at, 1)[0] : { id, title, done, total, adding: false };
        if (column(to) === col) shown.splice(clamp(index, 0, shown.length), 0, card);
        break;
      }
      case 'addCard': {
        if (col !== 'todo') break;
        const [title, seq] = w.args as Args<'addCard'>;
        const reply = w.reply as Ack | undefined;
        if (reply) {
          if (!shown.some((c) => c.id === reply.id)) shown.push({ id: reply.id, title, done: 0, total: 0, adding: false });
        } else {
          shown.push({ id: -seq, title, done: 0, total: 0, adding: true });
        }
        break;
      }
      case 'renameCard': {
        const [id, title] = w.args as Args<'renameCard'>;
        shown = shown.map((c) => (c.id === id ? { ...c, title } : c));
        break;
      }
      case 'archiveCard': {
        const [id] = w.args as Args<'archiveCard'>;
        shown = shown.filter((c) => c.id !== id);
        break;
      }
      case 'toggleItem': {
        const [cardId, , done] = w.args as Args<'toggleItem'>;
        shown = shown.map((c) => (c.id === cardId ? { ...c, done: clamp(c.done + (done ? 1 : -1), 0, c.total) } : c));
        break;
      }
      case 'addItem': {
        const [cardId] = w.args as Args<'addItem'>;
        shown = shown.map((c) => (c.id === cardId ? { ...c, total: c.total + 1 } : c));
        break;
      }
      default:
        break;
    }
  }
  return shown;
}

function overlayChecklist(cardId: number, answer: Item[], writes: readonly Write[]): Item[] {
  let shown = answer.map((i) => ({ ...i }));
  for (const w of live(writes)) {
    if (w.source === 'toggleItem') {
      const [card, itemId, done] = w.args as Args<'toggleItem'>;
      if (card === cardId) shown = shown.map((i) => (i.id === itemId ? { ...i, done } : i));
    } else if (w.source === 'addItem') {
      const [card, text, seq] = w.args as Args<'addItem'>;
      if (card !== cardId) continue;
      const reply = w.reply as Ack | undefined;
      if (reply) {
        if (!shown.some((i) => i.id === reply.id)) shown.push({ id: reply.id, text, done: false, adding: false });
      } else {
        shown.push({ id: -seq, text, done: false, adding: true });
      }
    }
  }
  return shown;
}

function overlayArchive(answer: Archived[], writes: readonly Write[]): Archived[] {
  let shown = answer.map((a) => ({ ...a }));
  for (const w of live(writes)) {
    if (w.source === 'restoreCard') {
      const [id] = w.args as Args<'restoreCard'>;
      shown = shown.filter((a) => a.id !== id);
    }
  }
  return shown;
}

export const overlay: Overlay = (source, args, answer, writes) => {
  if (source === 'fetchCards') {
    const [col] = args as Args<'fetchCards'>;
    return overlayColumn(column(col), answer as Card[], writes) as never;
  }
  if (source === 'fetchChecklist') {
    const [id] = args as Args<'fetchChecklist'>;
    return overlayChecklist(id, answer as Item[], writes) as never;
  }
  if (source === 'fetchArchived') return overlayArchive(answer as Archived[], writes) as never;
  return undefined;
};
