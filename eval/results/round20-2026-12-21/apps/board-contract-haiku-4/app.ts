import * as api from './src/api.js';
import type { Answer, Overlay, Result, Sources } from './app.contract.d.ts';

export const grants = '';

type Card = Result<'fetchCards'>[number];
type Item = Result<'fetchChecklist'>[number];
type Archived = Result<'fetchArchived'>[number];
type Column = 'todo' | 'doing' | 'done';

// A write as the overlay sees it: its source, the send's arguments, and its reply once it has landed.
type Write = { source: string; args: unknown[]; reply?: { id: number }; answered: boolean };

const sources: Sources = {
  fetchCards: async ([column]) =>
    (await api.fetchCards(column as Column)).map(({ id, title, done, total }) => ({ id, title, done, total })),
  fetchChecklist: async ([id]) =>
    (await api.fetchChecklist(id)).map(i => ({ id: i.id, text: i.text, done: i.done, adding: false })),
  fetchArchived: async () => (await api.fetchArchived()).map(({ id, title }) => ({ id, title })),
  moveCard: async ([id, column, pos]) => ({ id: (await api.moveCard(id, column as Column, pos)).id }),
  renameCard: async ([id, title]) => ({ id: (await api.renameCard(id, title)).id }),
  archiveCard: async ([id]) => ({ id: (await api.archiveCard(id)).id }),
  addCard: async ([column, title]) => ({ id: (await api.addCard(column as Column, title)).id }),
  toggleItem: async ([cardId, itemId, done]) => ({ id: (await api.toggleItem(cardId, itemId, done)).id }),
  addItem: async ([cardId, text]) => ({ id: (await api.addItem(cardId, text)).id }),
  restoreCard: async ([id]) => ({ id: (await api.restoreCard(id)).id }),
};
export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);

// The overlay shows each pending write over the server's answer, in send order. A declined write stops
// showing on its own, so a card or item that the server refused goes back where it was.
const replyId = (w: Write): number | undefined => w.reply?.id;

const shownCards = (col: string, base: Card[], writes: Write[]): Card[] => {
  let cards: Card[] = base.map(c => ({ ...c }));
  writes.forEach((w, i) => {
    const a = w.args;
    switch (w.source) {
      case 'moveCard': {
        const [id, to, pos, title, done, total] = a as [number, string, number, string, number, number];
        cards = cards.filter(c => c.id !== id);
        if (to === col) cards.splice(Math.min(Math.max(pos, 0), cards.length), 0, { id, title, done, total });
        break;
      }
      case 'renameCard': {
        const [id, title] = a as [number, string];
        cards = cards.map(c => (c.id === id ? { ...c, title } : c));
        break;
      }
      case 'archiveCard': {
        const [id] = a as [number];
        cards = cards.filter(c => c.id !== id);
        break;
      }
      case 'toggleItem': {
        const [cardId, , done] = a as [number, number, boolean];
        cards = cards.map(c => (c.id === cardId ? { ...c, done: c.done + (done ? 1 : -1) } : c));
        break;
      }
      case 'addItem': {
        const [cardId] = a as [number, string];
        cards = cards.map(c => (c.id === cardId ? { ...c, total: c.total + 1 } : c));
        break;
      }
      case 'addCard': {
        const [to, title] = a as [string, string];
        if (to !== col) break;
        const id = replyId(w) ?? -(i + 1);
        if (!cards.some(c => c.id === id)) cards.push({ id, title, done: 0, total: 0 });
        break;
      }
    }
  });
  return cards;
};

const shownItems = (cardId: number, base: Item[], writes: Write[]): Item[] => {
  let items: Item[] = base.map(i => ({ ...i }));
  writes.forEach((w, i) => {
    const a = w.args;
    if (a[0] !== cardId) return;
    if (w.source === 'toggleItem') {
      const [, itemId, done] = a as [number, number, boolean];
      items = items.map(it => (it.id === itemId ? { ...it, done } : it));
    } else if (w.source === 'addItem') {
      const [, text] = a as [number, string];
      const id = replyId(w);
      if (id === undefined) items.push({ id: -(i + 1), text, done: false, adding: true });
      else if (!items.some(it => it.id === id)) items.push({ id, text, done: false, adding: false });
    }
  });
  return items;
};

const shownArchived = (base: Archived[], writes: Write[]): Archived[] => {
  let list: Archived[] = base.slice();
  for (const w of writes) {
    if (w.source === 'restoreCard') list = list.filter(a => a.id !== (w.args[0] as number));
  }
  return list;
};

export const overlay: Overlay = (source, args, answer, writes) => {
  const ws = writes as unknown as Write[];
  if (source === 'fetchCards') return shownCards(String(args[0]), answer as Card[], ws);
  if (source === 'fetchChecklist') return shownItems(args[0] as number, answer as Item[], ws);
  if (source === 'fetchArchived') return shownArchived(answer as Archived[], ws);
  return undefined;
};
