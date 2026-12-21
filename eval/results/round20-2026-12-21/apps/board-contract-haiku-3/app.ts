import type { Answer, Overlay, Sources } from './app.contract.d.ts';
import * as api from './src/api.js';

export const grants = '';

type Column = 'todo' | 'doing' | 'done';
type Row = { id: number; title: string; done: number; total: number };
type Item = { id: number; text: string; done: boolean };
type Archived = { id: number; title: string };
type Reply = { ok: boolean; error: string; id: number };
type Cards = { cards: Row[]; error: string };
type Checklist = { items: Item[]; error: string };
type ArchivedList = { items: Archived[]; error: string };

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const accepted = (id: number): Reply => ({ ok: true, error: '', id });
const declined = (e: unknown): Reply => ({ ok: false, error: message(e), id: 0 });

// Reads fail as data: the view shows the message and offers a retry.
const cardsOf = (column: Column): Promise<Cards> =>
  api.fetchCards(column).then(
    (cards) => ({ cards: cards.map(({ id, title, done, total }) => ({ id, title, done, total })), error: '' }),
    (e) => ({ cards: [], error: message(e) }),
  );

const sources: Sources = {
  loadCards: ([column]) => cardsOf(column as Column),
  loadChecklist: ([id]) =>
    api.fetchChecklist(id).then(
      (items): Checklist => ({ items: items.map(({ id, text, done }) => ({ id, text, done })), error: '' }),
      (e): Checklist => ({ items: [], error: message(e) }),
    ),
  loadArchived: () =>
    api.fetchArchived().then(
      (list): ArchivedList => ({ items: list.map(({ id, title }) => ({ id, title })), error: '' }),
      (e): ArchivedList => ({ items: [], error: message(e) }),
    ),

  // Writes answer with a reply either way: a refusal is data the view shows, not a thrown error.
  moveCard: ([card, column, index]) =>
    api.moveCard(card.id, column as Column, index).then((r) => accepted(r.id), declined),
  renameCard: ([id, title]) => api.renameCard(id, title).then((r) => accepted(r.id), declined),
  addCard: ([column, title]) => api.addCard(column as Column, title).then((r) => accepted(r.id), declined),
  archiveCard: ([id]) => api.archiveCard(id).then(() => accepted(id), declined),
  toggleItem: ([cardId, itemId, done]) =>
    api.toggleItem(cardId, itemId, done).then(() => accepted(itemId), declined),
  addItem: ([cardId, text]) => api.addItem(cardId, text).then((r) => accepted(r.id), declined),
  restoreCard: ([id]) => api.restoreCard(id).then(() => accepted(id), declined),
};

// A write still to show: no fetch asked after its reply has answered it, and it was not declined.
const showing = (w: { answered: boolean; reply?: unknown }): boolean => {
  if (w.answered) return false;
  const reply = w.reply as Reply | undefined;
  return reply === undefined || reply.ok;
};

// Each write shows over the column it changes until the fetch that follows its reply.
export const overlay: Overlay = (source, args, answer, writes) => {
  if (source === 'loadCards') {
    const column = args[0] as Column;
    const shown = answer as Cards;
    if (shown.error !== '') return undefined;
    let cards = shown.cards.map((c) => ({ ...c }));
    writes.forEach((w, index) => {
      if (!showing(w)) return;
      const reply = w.reply as Reply | undefined;
      switch (w.source) {
        case 'moveCard': {
          const [card, to, at] = w.args as [Row, Column, number];
          cards = cards.filter((c) => c.id !== card.id);
          if (to === column) cards.splice(Math.min(Math.max(at, 0), cards.length), 0, { ...card });
          break;
        }
        case 'renameCard': {
          const [id, title] = w.args as [number, string];
          cards = cards.map((c) => (c.id === id ? { ...c, title } : c));
          break;
        }
        case 'archiveCard': {
          const [id] = w.args as [number];
          cards = cards.filter((c) => c.id !== id);
          break;
        }
        case 'addCard': {
          const [to, title] = w.args as [Column, string];
          // A pending add has a negative id until its reply brings the real one.
          if (to === column) cards.push({ id: reply ? reply.id : -(index + 1), title, done: 0, total: 0 });
          break;
        }
        case 'toggleItem': {
          const [cardId, , done] = w.args as [number, number, boolean];
          cards = cards.map((c) => (c.id === cardId ? { ...c, done: c.done + (done ? 1 : -1) } : c));
          break;
        }
        case 'addItem': {
          const [cardId] = w.args as [number, string];
          cards = cards.map((c) => (c.id === cardId ? { ...c, total: c.total + 1 } : c));
          break;
        }
      }
    });
    return { cards, error: '' } as never;
  }

  if (source === 'loadChecklist') {
    const cardId = args[0] as number;
    const shown = answer as Checklist;
    let items = shown.items.map((i) => ({ ...i }));
    writes.forEach((w, index) => {
      if (!showing(w)) return;
      const reply = w.reply as Reply | undefined;
      switch (w.source) {
        case 'toggleItem': {
          const [id, itemId, done] = w.args as [number, number, boolean];
          if (id === cardId) items = items.map((i) => (i.id === itemId ? { ...i, done } : i));
          break;
        }
        case 'addItem': {
          const [id, text] = w.args as [number, string];
          if (id === cardId) items.push({ id: reply ? reply.id : -(index + 1), text, done: false });
          break;
        }
      }
    });
    return { items, error: shown.error } as never;
  }

  if (source === 'loadArchived') {
    const shown = answer as ArchivedList;
    let items = shown.items.map((a) => ({ ...a }));
    for (const w of writes) {
      if (!showing(w) || w.source !== 'restoreCard') continue;
      const [id] = w.args as [number];
      items = items.filter((a) => a.id !== id);
    }
    return { items, error: shown.error } as never;
  }

  return undefined;
};

export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);
