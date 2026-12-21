// The sprint board's data module: each source asks the backend (src/api.js) and answers
// exactly its shape; `overlay` lays the writes still out over what the server last said,
// so a write shows at once and a declined one goes away with no undo code.
import type { Answer, Overlay, Result, Sources, Write } from './app.contract.d.ts';
import * as api from './src/api.js';

export const grants = '';

type Card = Result<'fetchCards'>[number];
type Item = Result<'fetchChecklist'>[number];
type Archived = Result<'fetchArchived'>[number];
type Column = 'todo' | 'doing' | 'done';

const asColumn = (c: string): Column => {
  if (c === 'todo' || c === 'doing' || c === 'done') return c;
  throw new Error(`unknown column ${c}`);
};
const cardKey = (id: number) => `c${id}`;
const itemKey = (id: number) => `i${id}`;
const toCard = (c: { id: number; title: string; done: number; total: number }): Card =>
  ({ id: c.id, title: c.title, done: c.done, total: c.total, adding: false, key: cardKey(c.id) });
const toItem = (i: { id: number; text: string; done: boolean }): Item =>
  ({ id: i.id, text: i.text, done: i.done, adding: false, key: itemKey(i.id) });

const sources: Sources = {
  fetchCards: async ([column]): Promise<Result<'fetchCards'>> =>
    (await api.fetchCards(asColumn(column))).map(toCard),
  fetchChecklist: async ([id]): Promise<Result<'fetchChecklist'>> =>
    (await api.fetchChecklist(id)).map(toItem),
  fetchArchived: async (): Promise<Result<'fetchArchived'>> =>
    (await api.fetchArchived()).map((a): Archived => ({ id: a.id, title: a.title })),

  moveCard: async ([id, _from, to, index]): Promise<Result<'moveCard'>> => {
    const r = await api.moveCard(id, asColumn(to), index);
    return { id: r.id, column: r.column, index: r.index };
  },
  renameCard: async ([id, title]): Promise<Result<'renameCard'>> => {
    const r = await api.renameCard(id, title);
    return { id: r.id, title: r.title };
  },
  addCard: async ([column, title]): Promise<Result<'addCard'>> => {
    const r = await api.addCard(asColumn(column), title);
    return { id: r.id, title: r.title };
  },
  archiveCard: async ([id]): Promise<Result<'archiveCard'>> => {
    const r = await api.archiveCard(id);
    return { id: r.id };
  },
  toggleItem: async ([cardId, itemId, done]): Promise<Result<'toggleItem'>> => {
    const r = await api.toggleItem(cardId, itemId, done);
    return { id: r.id, text: '', done: r.done };
  },
  addItem: async ([cardId, text]): Promise<Result<'addItem'>> => {
    const r = await api.addItem(cardId, text);
    return { id: r.id, text: r.text, done: r.done };
  },
  restoreCard: async ([id]): Promise<Result<'restoreCard'>> => {
    const r = await api.restoreCard(id);
    return { id: r.id };
  },
};
export const answer: Answer = (source, args, store, storage, native) => sources[source](args, store, storage, native);

// One column as shown: the server's answer, then each write not yet in an answer, in order.
function overlayColumn(column: string, answer: Card[], writes: readonly Write[]): Card[] {
  let shown = answer.map((c) => ({ ...c }));
  const at = (id: number) => shown.findIndex((c) => c.id === id && !c.adding);
  for (const w of writes) {
    if (w.answered) continue; // an answer asked after its reply already says where things are
    switch (w.source) {
      case 'moveCard': {
        const [id, , to, index, title, done, total] = w.args;
        const i = at(id);
        const existing = i >= 0 ? shown[i] : undefined;
        if (i >= 0) shown = shown.filter((_, j) => j !== i);
        if (to === column) {
          const card = existing ?? toCard({ id, title, done, total });
          const pos = Math.max(0, Math.min(index, shown.length));
          shown = [...shown.slice(0, pos), card, ...shown.slice(pos)];
        }
        break;
      }
      case 'renameCard': {
        const [id, title] = w.args;
        const i = at(id);
        if (i >= 0) shown[i] = { ...shown[i], title };
        break;
      }
      case 'addCard': {
        const [col, title] = w.args;
        if (col !== column) break;
        if (w.reply) {
          if (at(w.reply.id) < 0) shown.push(toCard({ id: w.reply.id, title: w.reply.title, done: 0, total: 0 }));
        } else {
          shown.push({ id: 0, title, done: 0, total: 0, adding: true, key: `add-${w.id}` });
        }
        break;
      }
      case 'archiveCard': {
        const [id] = w.args;
        shown = shown.filter((c) => c.adding || c.id !== id);
        break;
      }
      case 'toggleItem': {
        const [cardId, , done] = w.args;
        const i = at(cardId);
        if (i >= 0) {
          const c = shown[i];
          shown[i] = { ...c, done: Math.max(0, Math.min(c.total, c.done + (done ? 1 : -1))) };
        }
        break;
      }
      case 'addItem': {
        const [cardId] = w.args;
        const i = at(cardId);
        if (i >= 0) shown[i] = { ...shown[i], total: shown[i].total + 1 };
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
  for (const w of writes) {
    if (w.answered) continue;
    if (w.source === 'toggleItem') {
      const [cid, itemId, done] = w.args;
      if (cid !== cardId) continue;
      shown = shown.map((i) => (i.id === itemId && !i.adding ? { ...i, done } : i));
    } else if (w.source === 'addItem') {
      const [cid, text] = w.args;
      if (cid !== cardId) continue;
      if (w.reply) {
        const r = w.reply;
        if (!shown.some((i) => i.id === r.id && !i.adding)) shown.push(toItem(r));
      } else {
        shown.push({ id: 0, text, done: false, adding: true, key: `add-${w.id}` });
      }
    }
  }
  return shown;
}

function overlayArchive(answer: Archived[], writes: readonly Write[]): Archived[] {
  let shown = [...answer];
  for (const w of writes) {
    if (w.answered || w.source !== 'restoreCard') continue;
    const [id] = w.args;
    shown = shown.filter((a) => a.id !== id);
  }
  return shown;
}

export const overlay: Overlay = (source, args, answer, writes) => {
  if (source === 'fetchCards') return overlayColumn((args as [string])[0], answer as Card[], writes) as never;
  if (source === 'fetchChecklist') return overlayChecklist((args as [number])[0], answer as Item[], writes) as never;
  if (source === 'fetchArchived') return overlayArchive(answer as Archived[], writes) as never;
  return undefined;
};
