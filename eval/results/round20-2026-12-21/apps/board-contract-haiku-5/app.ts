import * as api from './src/api.js';
import type { Answer, Result, Sources } from './app.contract.d.ts';

export const grants = '';

type Reply = Result<'loadColumn'>;
type Column = 'todo' | 'doing' | 'done';

const blankCard = { id: 0, title: '', done: 0, total: 0, adding: false };

// Every reply carries all of the shape's fields; a request's own fields come back so
// the view can undo a declined write where it was.
const reply = (fields: Partial<Reply> = {}): Reply => ({
  ok: true, error: '', id: 0, tempId: 0, cardId: 0, itemId: 0, done: false, title: '', oldTitle: '',
  text: '', card: blankCard, column: '', from: '', fromIndex: 0, index: 0, cards: [], items: [], archived: [],
  ...fields,
});
const failed = (e: unknown, fields: Partial<Reply> = {}): Reply =>
  reply({ ...fields, ok: false, error: e instanceof Error ? e.message : String(e) });

const sources: Sources = {
  loadColumn: async ([column]) => {
    try {
      const cards = await api.fetchCards(column as Column);
      return reply({ cards: cards.map(c => ({ id: c.id, title: c.title, done: c.done, total: c.total, adding: false })) });
    } catch (e) {
      return failed(e);
    }
  },
  moveCard: async ([card, column, index, from, fromIndex]) => {
    const echo = { card, column, index, from, fromIndex };
    try {
      await api.moveCard(card.id, column as Column, index);
      return reply(echo);
    } catch (e) {
      return failed(e, echo);
    }
  },
  renameCard: async ([id, title, oldTitle]) => {
    const echo = { id, title, oldTitle };
    try {
      await api.renameCard(id, title);
      return reply(echo);
    } catch (e) {
      return failed(e, echo);
    }
  },
  addCard: async ([column, title, tempId]) => {
    try {
      const card = await api.addCard(column as Column, title);
      return reply({ tempId, id: card.id, title, column });
    } catch (e) {
      return failed(e, { tempId, title, column });
    }
  },
  archiveCard: async ([card, from, fromIndex]) => {
    const echo = { card, from, fromIndex };
    try {
      await api.archiveCard(card.id);
      return reply(echo);
    } catch (e) {
      return failed(e, echo);
    }
  },
  loadChecklist: async ([cardId]) => {
    try {
      const items = await api.fetchChecklist(cardId);
      return reply({ items: items.map(i => ({ id: i.id, text: i.text, done: i.done, adding: false })) });
    } catch (e) {
      return failed(e);
    }
  },
  toggleItem: async ([cardId, itemId, done]) => {
    const echo = { cardId, itemId, done };
    try {
      await api.toggleItem(cardId, itemId, done);
      return reply(echo);
    } catch (e) {
      return failed(e, echo);
    }
  },
  addItem: async ([cardId, text, tempId]) => {
    try {
      const item = await api.addItem(cardId, text);
      return reply({ cardId, tempId, id: item.id, text });
    } catch (e) {
      return failed(e, { cardId, tempId, text });
    }
  },
  loadArchive: async () => {
    try {
      const archived = await api.fetchArchived();
      return reply({ archived });
    } catch (e) {
      return failed(e);
    }
  },
  restoreCard: async ([id, title, index]) => {
    try {
      await api.restoreCard(id);
      return reply({ id, title, index });
    } catch (e) {
      return failed(e, { id, title, index });
    }
  },
};

export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);
