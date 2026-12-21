import type { Answer, Overlay, Result, Sources, Write } from './app.contract.d.ts';
import * as api from './src/api.js';
import type { Column } from './src/api.js';

export const grants = '';

type Card = Result<'fetchCards'>[number];
type Item = Result<'fetchChecklist'>[number];
type Archived = Result<'fetchArchived'>[number];

const COLUMNS: readonly string[] = ['todo', 'doing', 'done'];
const column = (c: string): Column => {
  if (!COLUMNS.includes(c)) throw new Error(`unknown column ${c}`);
  return c as Column;
};

/** A rejection reaches the view as an Error whose message is the server's. */
const plain = (e: unknown): Error => new Error(e instanceof Error ? e.message : String(e));
async function call<T>(p: () => Promise<T>): Promise<T> {
  try {
    return await p();
  } catch (e) {
    throw plain(e);
  }
}

// Every answer is projected onto its shape field by field: an extra field from the server
// would otherwise fail a read, or turn an accepted write into a failed one.
const sources: Sources = {
  fetchCards: ([col]) => call(async (): Promise<Card[]> =>
    (await api.fetchCards(column(col))).map((c) => ({ id: c.id, title: c.title, done: c.done, total: c.total }))),
  fetchChecklist: ([id]) => call(async (): Promise<Item[]> =>
    (await api.fetchChecklist(id)).map((i) => ({ id: i.id, text: i.text, done: i.done }))),
  fetchArchived: () => call(async (): Promise<Archived[]> =>
    (await api.fetchArchived()).map((a) => ({ id: a.id, title: a.title }))),
  moveCard: ([id, col, index]) => call(async (): Promise<Result<'moveCard'>> => {
    const r = await api.moveCard(id, column(col), index);
    return { id: r.id, column: r.column, index: r.index };
  }),
  renameCard: ([id, title]) => call(async (): Promise<Result<'renameCard'>> => {
    const r = await api.renameCard(id, title);
    return { id: r.id, title: r.title };
  }),
  addCard: ([col, title]) => call(async (): Promise<Result<'addCard'>> => {
    const r = await api.addCard(column(col), title);
    return { id: r.id, title: r.title };
  }),
  archiveCard: ([id]) => call(async (): Promise<Result<'archiveCard'>> => ({ id: (await api.archiveCard(id)).id })),
  toggleItem: ([cardId, itemId, done]) => call(async (): Promise<Result<'toggleItem'>> => {
    const r = await api.toggleItem(cardId, itemId, done);
    return { id: r.id, done: r.done };
  }),
  addItem: ([cardId, text]) => call(async (): Promise<Result<'addItem'>> => {
    const r = await api.addItem(cardId, text);
    return { id: r.id, text: r.text, done: r.done };
  }),
  restoreCard: ([id]) => call(async (): Promise<Result<'restoreCard'>> => ({ id: (await api.restoreCard(id)).id })),
};
export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);

// ---- Optimistic writes -------------------------------------------------------------------
// A write shows over a read until an answer asked after its reply lands (`answered`): that
// answer already holds it. A declined write is dropped by the runner, which re-reads.

/** A column with the writes still unconfirmed by its answer laid over it, in order. */
function overlayColumn(col: string, answer: readonly Card[], writes: readonly Write[]): Card[] {
  let cards: Card[] = answer.map((c) => ({ ...c }));
  const bump = (id: number, f: (c: Card) => Card) => { cards = cards.map((c) => (c.id === id ? f(c) : c)); };
  for (const w of writes) {
    if (w.answered) continue;
    switch (w.source) {
      case 'moveCard': {
        const [id, to, index, title, done, total] = w.args;
        const here = cards.find((c) => c.id === id);
        cards = cards.filter((c) => c.id !== id);
        if (to === col) {
          const moved = here ?? { id, title, done, total };
          const at = Math.max(0, Math.min(index, cards.length));
          cards = [...cards.slice(0, at), moved, ...cards.slice(at)];
        }
        break;
      }
      case 'renameCard': {
        const [id, title] = w.args;
        bump(id, (c) => ({ ...c, title }));
        break;
      }
      case 'archiveCard': {
        const [id] = w.args;
        cards = cards.filter((c) => c.id !== id);
        break;
      }
      case 'addCard': {
        const [to, title, key] = w.args;
        if (to !== col) break;
        const id = w.reply ? w.reply.id : -key;
        if (!cards.some((c) => c.id === id)) cards.push({ id, title: w.reply ? w.reply.title : title, done: 0, total: 0 });
        break;
      }
      case 'toggleItem': {
        const [cardId, , done] = w.args;
        bump(cardId, (c) => ({ ...c, done: Math.max(0, Math.min(c.total, c.done + (done ? 1 : -1))) }));
        break;
      }
      case 'addItem': {
        const [cardId] = w.args;
        bump(cardId, (c) => ({ ...c, total: c.total + 1 }));
        break;
      }
      default:
        break;
    }
  }
  return cards;
}

function overlayChecklist(cardId: number, answer: readonly Item[], writes: readonly Write[]): Item[] {
  let items: Item[] = answer.map((i) => ({ ...i }));
  for (const w of writes) {
    if (w.answered) continue;
    if (w.source === 'toggleItem') {
      const [card, itemId, done] = w.args;
      if (card === cardId) items = items.map((i) => (i.id === itemId ? { ...i, done } : i));
    } else if (w.source === 'addItem') {
      const [card, text, key] = w.args;
      if (card !== cardId) continue;
      const item = w.reply ? { id: w.reply.id, text: w.reply.text, done: w.reply.done } : { id: -key, text, done: false };
      if (!items.some((i) => i.id === item.id)) items.push(item);
    }
  }
  return items;
}

function overlayArchive(answer: readonly Archived[], writes: readonly Write[]): Archived[] {
  let rows: Archived[] = answer.map((a) => ({ ...a }));
  for (const w of writes) {
    if (w.answered) continue;
    if (w.source === 'restoreCard') {
      const [id] = w.args;
      rows = rows.filter((a) => a.id !== id);
    }
  }
  return rows;
}

export const overlay: Overlay = (source, args, answer, writes) => {
  if (source === 'fetchCards') return overlayColumn(args[0] as string, answer as Card[], writes) as never;
  if (source === 'fetchChecklist') return overlayChecklist(args[0] as number, answer as Item[], writes) as never;
  if (source === 'fetchArchived') return overlayArchive(answer as Archived[], writes) as never;
  return undefined;
};
