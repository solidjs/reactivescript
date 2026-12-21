// The board's data module: each source asks src/api.js and answers its shape exactly.
// A write the server declines rejects with its message; `overlay` lays the writes still out
// over the last answers, and a declined one drops out as its reply fails.
import * as api from './src/api.js';
import type { Answer, Overlay, Result, Sources, Write } from './app.contract.d.ts';

export const grants = '';

type Card = Result<'loadCards'>[number];
type Item = Result<'loadChecklist'>[number];
type Archived = Result<'loadArchived'>[number];
type Reply = Result<'moveCard'>;
type Column = 'todo' | 'doing' | 'done';

const COLUMNS: readonly Column[] = ['todo', 'doing', 'done'];
const column = (name: string): Column => {
  if ((COLUMNS as readonly string[]).includes(name)) return name as Column;
  throw new Error(`unknown column ${name}`);
};
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));
// A read that fails rethrows its own message, so the view's failure reads it as the server said it.
const read = async <T>(ask: () => Promise<T>): Promise<T> => {
  try {
    return await ask();
  } catch (e) {
    throw new Error(message(e));
  }
};
// A declined write rejects with the server's message, and with the card it was about as its
// `reason`, so the view can tell whose error it is.
const write = async (card: number, ask: () => Promise<number>): Promise<Reply> => {
  try {
    const id = await ask();
    return { ok: true, error: '', id, card };
  } catch (e) {
    throw Object.assign(new Error(message(e)), { reason: String(card) });
  }
};

const toCard = (c: { id: number; title: string; done: number; total: number }): Card => ({
  id: c.id, title: c.title, done: c.done, total: c.total, adding: false, key: `c${c.id}`,
});
const toItem = (i: { id: number; text: string; done: boolean }): Item => ({
  id: i.id, text: i.text, done: i.done, adding: false, key: `i${i.id}`,
});

const sources: Sources = {
  loadCards: ([col]) => read(async () => (await api.fetchCards(column(col))).map(toCard)),
  loadChecklist: ([id]) => read(async () => (await api.fetchChecklist(id)).map(toItem)),
  loadArchived: () => read(async () => (await api.fetchArchived()).map((a): Archived => ({ id: a.id, title: a.title }))),
  moveCard: ([id, , to, index]) => write(id, async () => (await api.moveCard(id, column(to), index)).id),
  renameCard: ([id, title]) => write(id, async () => (await api.renameCard(id, title)).id),
  addCard: ([title]) => write(0, async () => (await api.addCard('todo', title)).id),
  archiveCard: ([id]) => write(id, async () => (await api.archiveCard(id)).id),
  toggleItem: ([cardId, itemId, done]) => write(cardId, async () => (await api.toggleItem(cardId, itemId, done)).id),
  addItem: ([cardId, text]) => write(cardId, async () => (await api.addItem(cardId, text)).id),
  restoreCard: ([id]) => write(id, async () => (await api.restoreCard(id)).id),
};
export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);

// A write shows while it is out, and after its reply until an answer asked after that
// reply (`answered`) has it. A declined write (`ok: false`) shows nothing.
const live = (w: Write): boolean => {
  const reply = w.reply as { ok?: boolean } | undefined;
  return !w.answered && !(reply && reply.ok === false);
};

const without = <T extends { id: number }>(xs: T[], id: number): T[] => xs.filter((x) => x.id !== id);

function overlayCards(col: string, answer: Card[], writes: readonly Write[]): Card[] {
  let cards = [...answer];
  for (const w of writes) {
    if (!live(w)) continue;
    switch (w.source) {
      case 'moveCard': {
        const [id, from, to, index, title, done, total] = w.args;
        if (to === col) {
          const card = cards.find((c) => c.id === id && !c.adding)
            ?? { id, title, done, total, adding: false, key: `c${id}` };
          cards = without(cards, id);
          const at = Math.max(0, Math.min(index, cards.length));
          cards.splice(at, 0, card);
        } else if (from === col) {
          cards = without(cards, id);
        }
        break;
      }
      case 'addCard': {
        if (col !== 'todo') break;
        const [title] = w.args;
        if (w.reply) {
          const id = w.reply.id;
          if (!cards.some((c) => c.id === id)) cards.push({ id, title, done: 0, total: 0, adding: false, key: `c${id}` });
        } else {
          cards.push({ id: -w.id - 1, title, done: 0, total: 0, adding: true, key: `w${w.id}` });
        }
        break;
      }
      case 'renameCard': {
        const [id, title] = w.args;
        cards = cards.map((c) => (c.id === id && !c.adding ? { ...c, title } : c));
        break;
      }
      case 'archiveCard': {
        const [id] = w.args;
        cards = cards.filter((c) => c.adding || c.id !== id);
        break;
      }
      default:
        break;
    }
  }
  return cards;
}

function overlayChecklist(cardId: number, answer: Item[], writes: readonly Write[]): Item[] {
  let items = [...answer];
  for (const w of writes) {
    if (!live(w)) continue;
    if (w.source === 'toggleItem') {
      const [card, itemId, done] = w.args;
      if (card === cardId) items = items.map((i) => (i.id === itemId && !i.adding ? { ...i, done } : i));
    } else if (w.source === 'addItem') {
      const [card, text] = w.args;
      if (card !== cardId) continue;
      if (w.reply) {
        const id = w.reply.id;
        if (!items.some((i) => i.id === id && !i.adding)) items.push({ id, text, done: false, adding: false, key: `i${id}` });
      } else {
        items.push({ id: -w.id - 1, text, done: false, adding: true, key: `w${w.id}` });
      }
    }
  }
  return items;
}

function overlayArchived(answer: Archived[], writes: readonly Write[]): Archived[] {
  let rows = [...answer];
  for (const w of writes) {
    if (live(w) && w.source === 'restoreCard') rows = without(rows, w.args[0]);
  }
  return rows;
}

export const overlay: Overlay = (source, args, answer, writes) => {
  if (source === 'loadCards') return overlayCards(String(args[0]), answer as Card[], writes) as never;
  if (source === 'loadChecklist') return overlayChecklist(Number(args[0]), answer as Item[], writes) as never;
  if (source === 'loadArchived') return overlayArchived(answer as Archived[], writes) as never;
  return undefined;
};
