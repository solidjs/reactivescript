import type { Answer, Overlay, Result, Sources } from './app.contract.d.ts';
import * as api from './src/api.js';

export const grants = '';

type Column = 'todo' | 'doing' | 'done';
type Card = { id: number; title: string; done: number; total: number };
type Item = { id: number; text: string; done: boolean };
type Archived = { id: number; title: string };

// A write the overlay lays over an answer. Its reply carries the server's id for a card or item it made.
type Write = { source: string; args: unknown; answered: boolean; reply?: unknown };

// A write still waiting for its reply has no id yet: a negative one, unique among the writes, stands in
// until the reply gives the real id. The view shows a negative id as "(adding…)" and gives it no buttons.
const provisionalId = (w: Write, i: number): number => (w.reply ? (w.reply as { id: number }).id : -(i + 1));

const sources: Sources = {
  fetchCards: ([column]): Promise<Result<'fetchCards'>> => api.fetchCards(column as Column),
  moveCard: async ([id, column, index]): Promise<Result<'moveCard'>> => ({
    id: (await api.moveCard(id, column as Column, index)).id,
  }),
  renameCard: async ([id, title]): Promise<Result<'renameCard'>> => ({
    id: (await api.renameCard(id, title)).id,
  }),
  addCard: async ([column, title]): Promise<Result<'addCard'>> => ({
    id: (await api.addCard(column as Column, title)).id,
  }),
  archiveCard: async ([id]): Promise<Result<'archiveCard'>> => ({
    id: (await api.archiveCard(id)).id,
  }),
  fetchChecklist: ([id]): Promise<Result<'fetchChecklist'>> => api.fetchChecklist(id),
  toggleItem: async ([cardId, itemId, done]): Promise<Result<'toggleItem'>> => ({
    id: (await api.toggleItem(cardId, itemId, done)).id,
  }),
  addItem: async ([cardId, text]): Promise<Result<'addItem'>> => ({
    id: (await api.addItem(cardId, text)).id,
  }),
  fetchArchived: (): Promise<Result<'fetchArchived'>> => api.fetchArchived(),
  restoreCard: async ([id]): Promise<Result<'restoreCard'>> => ({
    id: (await api.restoreCard(id)).id,
  }),
};

export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);

// Optimistic writes. Each write shows over the answer until the first answer asked after its reply landed
// (`answered`), which already includes it; a declined write stops showing, and its column is asked again.
export const overlay: Overlay = (source, args, answer, writes) => {
  if (source === 'fetchCards') {
    const column = args[0] as Column;
    let shown = (answer as Card[]).map((c) => ({ ...c }));
    writes.forEach((w: Write, i) => {
      if (w.answered) return;
      const a = w.args as unknown[];
      switch (w.source) {
        case 'moveCard': {
          const [id, to, index, title, done, total] = a as [number, Column, number, string, number, number];
          shown = shown.filter((c) => c.id !== id);
          if (to === column) shown.splice(Math.min(index, shown.length), 0, { id, title, done, total });
          break;
        }
        case 'renameCard': {
          const [id, title] = a as [number, string];
          shown = shown.map((c) => (c.id === id ? { ...c, title } : c));
          break;
        }
        case 'archiveCard': {
          const [id] = a as [number];
          shown = shown.filter((c) => c.id !== id);
          break;
        }
        case 'addCard': {
          const [to, title] = a as [Column, string];
          if (to === column) shown.push({ id: provisionalId(w, i), title, done: 0, total: 0 });
          break;
        }
        case 'toggleItem': {
          const [cardId, , done] = a as [number, number, boolean];
          shown = shown.map((c) =>
            c.id === cardId ? { ...c, done: Math.max(0, Math.min(c.total, c.done + (done ? 1 : -1))) } : c,
          );
          break;
        }
        case 'addItem': {
          const [cardId] = a as [number, string];
          shown = shown.map((c) => (c.id === cardId ? { ...c, total: c.total + 1 } : c));
          break;
        }
      }
    });
    return shown as never;
  }
  if (source === 'fetchChecklist') {
    const [card] = args as [number];
    let shown = (answer as Item[]).map((it) => ({ ...it }));
    writes.forEach((w: Write, i) => {
      if (w.answered) return;
      const a = w.args as unknown[];
      if (w.source === 'toggleItem') {
        const [cardId, itemId, done] = a as [number, number, boolean];
        if (cardId === card) shown = shown.map((it) => (it.id === itemId ? { ...it, done } : it));
      }
      if (w.source === 'addItem') {
        const [cardId, text] = a as [number, string];
        if (cardId === card) shown.push({ id: provisionalId(w, i), text, done: false });
      }
    });
    return shown as never;
  }
  if (source === 'fetchArchived') {
    let shown = (answer as Archived[]).map((r) => ({ ...r }));
    for (const w of writes) {
      if (w.answered || w.source !== 'restoreCard') continue;
      const [id] = w.args as [number];
      shown = shown.filter((r) => r.id !== id);
    }
    return shown as never;
  }
  return undefined;
};
