import * as api from './src/api.js';
import type { Column } from './src/api.js';
import type { Answer, Sources } from './app.contract.d.ts';

export const grants = '';

// Every api refusal becomes an authored reply, so each write's reply lands and runs its `then`.
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const column = (c: string): Column => c as Column;

const sources: Sources = {
  fetchCards: async ([col]) => {
    try {
      const cards = await api.fetchCards(column(col));
      return { error: '', cards: cards.map((c) => ({ id: c.id, title: c.title, done: c.done, total: c.total })) };
    } catch (e) {
      return { error: message(e), cards: [] };
    }
  },
  moveCard: async ([card, col, index, fromColumn, fromIndex, gen]) => {
    try {
      await api.moveCard(card.id, column(col), index);
      return { ok: true, error: '', card, fromColumn, fromIndex, gen };
    } catch (e) {
      return { ok: false, error: message(e), card, fromColumn, fromIndex, gen };
    }
  },
  renameCard: async ([card, title, gen]) => {
    try {
      await api.renameCard(card.id, title);
      return { ok: true, error: '', card, gen };
    } catch (e) {
      return { ok: false, error: message(e), card, gen };
    }
  },
  archiveCard: async ([card, col, index, gen]) => {
    try {
      await api.archiveCard(card.id);
      return { ok: true, error: '', card, column: col, index, gen };
    } catch (e) {
      return { ok: false, error: message(e), card, column: col, index, gen };
    }
  },
  addCard: async ([temp, col, title, gen]) => {
    try {
      const made = await api.addCard(column(col), title);
      return { ok: true, error: '', temp, id: made.id, gen };
    } catch (e) {
      return { ok: false, error: message(e), temp, id: 0, gen };
    }
  },
  fetchChecklist: async ([id]) => {
    try {
      const items = await api.fetchChecklist(id);
      return { error: '', items: items.map((i) => ({ id: i.id, text: i.text, done: i.done })) };
    } catch (e) {
      return { error: message(e), items: [] };
    }
  },
  toggleItem: async ([cardId, itemId, done, gen]) => {
    try {
      await api.toggleItem(cardId, itemId, done);
      return { ok: true, error: '', cardId, itemId, done, gen };
    } catch (e) {
      return { ok: false, error: message(e), cardId, itemId, done, gen };
    }
  },
  addItem: async ([cardId, text, temp, gen]) => {
    try {
      const made = await api.addItem(cardId, text);
      return { ok: true, error: '', cardId, temp, id: made.id, gen };
    } catch (e) {
      return { ok: false, error: message(e), cardId, temp, id: 0, gen };
    }
  },
  fetchArchived: async () => {
    try {
      const cards = await api.fetchArchived();
      return { error: '', cards: cards.map((c) => ({ id: c.id, title: c.title })) };
    } catch (e) {
      return { error: message(e), cards: [] };
    }
  },
  restoreCard: async ([card, index, gen]) => {
    try {
      await api.restoreCard(card.id);
      return { ok: true, error: '', card, index, gen };
    } catch (e) {
      return { ok: false, error: message(e), card, index, gen };
    }
  },
};

export const answer: Answer = (source, args, store, storage, native) => sources[source](args, store, storage, native);
