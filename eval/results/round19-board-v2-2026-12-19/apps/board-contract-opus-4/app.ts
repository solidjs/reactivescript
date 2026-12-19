// Sprint board: the data module. Each source asks the backend (src/api.js) and answers
// exactly its declared shape; `overlay` lays the writes still in flight over the
// columns, the checklist and the archive, so the board shows a write before the
// server answers it, and drops it by itself when the server declines.
import type { Answer, Overlay, Result, Sources, Write } from './app.contract.d.ts';
import * as api from './src/api.js';

export const grants = '';

type Column = 'todo' | 'doing' | 'done';
type Card = Result<'fetchCards'>[number];
type Item = Result<'fetchChecklist'>[number];
type Archived = Result<'fetchArchived'>[number];

const COLUMNS: readonly string[] = ['todo', 'doing', 'done'];
function column(name: string): Column {
  if (!COLUMNS.includes(name)) throw new Error(`unknown column ${name}`);
  return name as Column;
}

/** The last decline of each kind of write. A parallel mutation's own failure is hidden
 * when a later send of it concluded first; this log keeps each kind's latest decline.
 * `stamp` is the number of the latest send of that kind the view had made when the
 * decline came, so the view shows it only while no newer action of its kind started. */
type Decline = Result<'writeErrors'>[number];
const declines = new Map<string, Decline>();
const latestStamp = new Map<string, number>();
function noting<T>(kind: string, card: number, stamp: number, write: () => Promise<T>): Promise<T> {
  latestStamp.set(kind, Math.max(latestStamp.get(kind) ?? 0, stamp));
  return write().catch((e: unknown) => {
    const message = e instanceof Error ? e.message : String(e);
    declines.set(kind, { kind, card, stamp: latestStamp.get(kind) ?? stamp, message });
    throw e;
  });
}

const sources: Sources = {
  writeErrors: () => [...declines.values()].map((d) => ({ ...d })),
  fetchCards: async ([col]) =>
    (await api.fetchCards(column(col))).map((c): Card => ({
      id: c.id, title: c.title, done: c.done, total: c.total, adding: false,
    })),
  moveCard: async ([id, col, index, , , , stamp]): Promise<Result<'moveCard'>> => {
    const r = await noting('move', id, stamp, () => api.moveCard(id, column(col), index));
    return { id: r.id, column: r.column, index: r.index };
  },
  renameCard: async ([id, title, stamp]): Promise<Result<'renameCard'>> => {
    const r = await noting('rename', id, stamp, () => api.renameCard(id, title));
    return { id: r.id, title: r.title };
  },
  addCard: async ([col, title, stamp]): Promise<Result<'addCard'>> => {
    const r = await noting('add', 0, stamp, () => api.addCard(column(col), title));
    return { id: r.id, title: r.title };
  },
  archiveCard: async ([id, stamp]): Promise<Result<'archiveCard'>> => {
    const r = await noting('archive', id, stamp, () => api.archiveCard(id));
    return { id: r.id };
  },
  fetchChecklist: async ([id]) =>
    (await api.fetchChecklist(id)).map((i): Item => ({ id: i.id, text: i.text, done: i.done, adding: false })),
  toggleItem: async ([cardId, itemId, done, stamp]): Promise<Result<'toggleItem'>> => {
    const r = await noting('item', cardId, stamp, () => api.toggleItem(cardId, itemId, done));
    return { id: r.id, done: r.done };
  },
  addItem: async ([cardId, text, stamp]): Promise<Result<'addItem'>> => {
    const r = await noting('item', cardId, stamp, () => api.addItem(cardId, text));
    return { id: r.id, text: r.text, done: r.done };
  },
  fetchArchived: async () =>
    (await api.fetchArchived()).map((a): Archived => ({ id: a.id, title: a.title })),
  restoreCard: async ([id, stamp]): Promise<Result<'restoreCard'>> => {
    const r = await noting('restore', id, stamp, () => api.restoreCard(id));
    return { id: r.id };
  },
};
export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);

/** A placeholder id for a card or item the server has not numbered yet: negative, so it
 * never meets a real one, and unique per write. */
const placeholderId = (w: Write) => -(w.id + 1);

/** One column as shown: its answer, then each write the answer does not include yet. */
function overlayColumn(col: string, answer: readonly Card[], writes: readonly Write[]): Card[] {
  let shown: Card[] = answer.map((c) => ({ ...c }));
  for (const w of writes) {
    // An answer asked after the write's reply landed is the server's word on it.
    if (w.answered) continue;
    switch (w.source) {
      case 'moveCard': {
        const [id, to, index, title, done, total] = w.args;
        const here = shown.find((c) => c.id === id);
        shown = shown.filter((c) => c.id !== id);
        if (to === col) {
          const card: Card = here ?? { id, title, done, total, adding: false };
          const at = Math.max(0, Math.min(index, shown.length));
          shown.splice(at, 0, card);
        }
        break;
      }
      case 'renameCard': {
        const [id, title] = w.args;
        shown = shown.map((c) => (c.id === id ? { ...c, title } : c));
        break;
      }
      case 'addCard': {
        const [to, title] = w.args;
        if (to !== col) break;
        if (w.reply) {
          const { id } = w.reply;
          if (!shown.some((c) => c.id === id)) shown.push({ id, title: w.reply.title, done: 0, total: 0, adding: false });
        } else {
          shown.push({ id: placeholderId(w), title, done: 0, total: 0, adding: true });
        }
        break;
      }
      case 'archiveCard': {
        const [id] = w.args;
        shown = shown.filter((c) => c.id !== id);
        break;
      }
      case 'toggleItem': {
        const [cardId, , done] = w.args;
        shown = shown.map((c) =>
          c.id === cardId ? { ...c, done: Math.max(0, Math.min(c.total, c.done + (done ? 1 : -1))) } : c);
        break;
      }
      case 'addItem': {
        const [cardId] = w.args;
        shown = shown.map((c) => (c.id === cardId ? { ...c, total: c.total + 1 } : c));
        break;
      }
      default:
        break;
    }
  }
  return shown;
}

/** A card's checklist as shown: toggles flipped, added items at the end. */
function overlayChecklist(cardId: number, answer: readonly Item[], writes: readonly Write[]): Item[] {
  let shown: Item[] = answer.map((i) => ({ ...i }));
  for (const w of writes) {
    if (w.answered) continue;
    if (w.source === 'toggleItem') {
      const [card, itemId, done] = w.args;
      if (card !== cardId) continue;
      shown = shown.map((i) => (i.id === itemId ? { ...i, done } : i));
    } else if (w.source === 'addItem') {
      const [card, text] = w.args;
      if (card !== cardId) continue;
      if (w.reply) {
        const { id } = w.reply;
        if (!shown.some((i) => i.id === id)) shown.push({ id, text: w.reply.text, done: w.reply.done, adding: false });
      } else {
        shown.push({ id: placeholderId(w), text, done: false, adding: true });
      }
    }
  }
  return shown;
}

/** The archive as shown: rows being restored taken off. */
function overlayArchive(answer: readonly Archived[], writes: readonly Write[]): Archived[] {
  let shown: Archived[] = answer.map((a) => ({ ...a }));
  for (const w of writes) {
    if (w.answered) continue;
    if (w.source === 'restoreCard') {
      const [id] = w.args;
      shown = shown.filter((a) => a.id !== id);
    }
  }
  return shown;
}

export const overlay: Overlay = (source, args, answer, writes) => {
  if (source === 'fetchCards') {
    const [col] = args as [string];
    return overlayColumn(col, answer as Card[], writes) as never;
  }
  if (source === 'fetchChecklist') {
    const [cardId] = args as [number];
    return overlayChecklist(cardId, answer as Item[], writes) as never;
  }
  if (source === 'fetchArchived') return overlayArchive(answer as Archived[], writes) as never;
  // The decline log shows its answer as it is; answering it here (not `undefined`) makes
  // every write count as shown in it, so a declined write asks it again.
  if (source === 'writeErrors') return (answer as Decline[]).map((d) => ({ ...d })) as never;
  return undefined;
};
