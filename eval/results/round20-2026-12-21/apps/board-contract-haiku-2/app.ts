import * as api from './src/api.js';
import type { Answer, Result, Sources } from './app.contract.d.ts';

export const grants = '';

type Column = 'todo' | 'doing' | 'done';

const failure = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const sources: Sources = {
  fetchColumn: async ([column]): Promise<Result<'fetchColumn'>> => {
    const cards = await api.fetchCards(column as Column);
    return {
      cards: cards.map((c, i) => ({
        id: c.id, title: c.title, done: c.done, total: c.total,
        col: column, pos: i, ccol: column, cpos: i, ctitle: c.title,
        hidden: false, op: 0, adding: false,
      })),
    };
  },
  fetchChecklist: async ([id]): Promise<Result<'fetchChecklist'>> => {
    const items = await api.fetchChecklist(id);
    return {
      items: items.map((it, i) => ({
        id: it.id, text: it.text, done: it.done, pos: i, cdone: it.done, op: 0, adding: false,
      })),
    };
  },
  fetchArchived: async (): Promise<Result<'fetchArchived'>> => {
    const archived = await api.fetchArchived();
    return { items: archived.map((a) => ({ id: a.id, title: a.title })) };
  },
  doMove: async ([id, column, index, op]): Promise<Result<'doMove'>> => {
    try {
      await api.moveCard(id, column as Column, index);
      return { ok: true, error: '', id, op, owner: id };
    } catch (e) {
      return { ok: false, error: failure(e), id, op, owner: id };
    }
  },
  doRename: async ([id, title, op]): Promise<Result<'doRename'>> => {
    try {
      await api.renameCard(id, title);
      return { ok: true, error: '', id, op, owner: id };
    } catch (e) {
      return { ok: false, error: failure(e), id, op, owner: id };
    }
  },
  doArchive: async ([id, op]): Promise<Result<'doArchive'>> => {
    try {
      await api.archiveCard(id);
      return { ok: true, error: '', id, op, owner: id };
    } catch (e) {
      return { ok: false, error: failure(e), id, op, owner: id };
    }
  },
  doAdd: async ([column, title, op]): Promise<Result<'doAdd'>> => {
    try {
      const card = await api.addCard(column as Column, title);
      return { ok: true, error: '', id: card.id, op, owner: 0 };
    } catch (e) {
      return { ok: false, error: failure(e), id: 0, op, owner: 0 };
    }
  },
  doToggle: async ([owner, item, done, op]): Promise<Result<'doToggle'>> => {
    try {
      await api.toggleItem(owner, item, done);
      return { ok: true, error: '', id: item, op, owner };
    } catch (e) {
      return { ok: false, error: failure(e), id: item, op, owner };
    }
  },
  doAddItem: async ([owner, text, op]): Promise<Result<'doAddItem'>> => {
    try {
      const it = await api.addItem(owner, text);
      return { ok: true, error: '', id: it.id, op, owner };
    } catch (e) {
      return { ok: false, error: failure(e), id: 0, op, owner };
    }
  },
  doRestore: async ([id, op]): Promise<Result<'doRestore'>> => {
    try {
      await api.restoreCard(id);
      return { ok: true, error: '', id, op, owner: id };
    } catch (e) {
      return { ok: false, error: failure(e), id, op, owner: id };
    }
  },
};

export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);
