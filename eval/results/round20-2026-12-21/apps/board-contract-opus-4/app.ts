import type { Answer, Overlay, Result, Sources } from './app.contract.d.ts';
import * as api from './src/api.js';

export const grants = '';

type Column = 'todo' | 'doing' | 'done';
type Card = Result<'cardsIn'>[number];
type Item = Result<'checklistOf'>[number];

const column = (c: string): Column => {
  if (c === 'todo' || c === 'doing' || c === 'done') return c;
  throw new Error(`unknown column ${c}`);
};

// Each answer is projected field by field onto its shape.
const sources: Sources = {
  cardsIn: async ([col]) => (await api.fetchCards(column(col))).map((c): Card => ({
    key: `card-${c.id}`, id: c.id, title: c.title, done: c.done, total: c.total, adding: false,
  })),
  checklistOf: async ([id]) => (await api.fetchChecklist(id)).map((i): Item => ({
    key: `item-${i.id}`, id: i.id, text: i.text, done: i.done, adding: false,
  })),
  archivedCards: async () => (await api.fetchArchived()).map((a) => ({ id: a.id, title: a.title })),
  moveCardTo: async ([id, , , , to, index]): Promise<Result<'moveCardTo'>> => {
    const r = await api.moveCard(id, column(to), index);
    return { id: r.id, column: r.column, index: r.index };
  },
  addCardTo: async ([col, title]): Promise<Result<'addCardTo'>> => {
    const r = await api.addCard(column(col), title);
    return { id: r.id, title: r.title };
  },
  renameCardTo: async ([id, title]): Promise<Result<'renameCardTo'>> => {
    const r = await api.renameCard(id, title);
    return { id: r.id, title: r.title };
  },
  archiveCardNow: async ([id]): Promise<Result<'archiveCardNow'>> => ({ id: (await api.archiveCard(id)).id }),
  toggleItemTo: async ([cardId, itemId, done]): Promise<Result<'toggleItemTo'>> => {
    const r = await api.toggleItem(cardId, itemId, done);
    return { id: r.id, done: r.done };
  },
  addItemTo: async ([cardId, text]): Promise<Result<'addItemTo'>> => {
    const r = await api.addItem(cardId, text);
    return { id: r.id, text: r.text, done: r.done };
  },
  restoreCardNow: async ([id]): Promise<Result<'restoreCardNow'>> => ({ id: (await api.restoreCard(id)).id }),
};
export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);

// What the page shows before the server answers: each write still out (or answered but not
// yet re-read) is laid over the last answer, in order. A declined write simply drops out.
type Write = Parameters<Overlay>[3][number];

const cardsOverlay = (col: string, answer: Card[], writes: readonly Write[]): Card[] => {
  let shown = answer.map((c) => ({ ...c }));
  for (const w of writes) {
    if (w.answered) continue; // the answer was read after this write landed, so it has it
    const args = w.args as unknown[];
    switch (w.source) {
      case 'moveCardTo': {
        const [id, title, done, total, to, index] = args as [number, string, number, number, string, number];
        const at = shown.findIndex((c) => c.id === id && !c.adding);
        const card: Card = at >= 0 ? shown[at] : { key: `card-${id}`, id, title, done, total, adding: false };
        if (at >= 0) shown.splice(at, 1);
        if (to === col) shown.splice(Math.max(0, Math.min(index, shown.length)), 0, card);
        break;
      }
      case 'addCardTo': {
        const [to, title] = args as [string, string];
        if (to !== col) break;
        const reply = w.reply as { id: number; title: string } | undefined;
        if (reply) {
          if (!shown.some((c) => c.id === reply.id && !c.adding)) {
            shown.push({ key: `card-${reply.id}`, id: reply.id, title: reply.title, done: 0, total: 0, adding: false });
          }
        } else {
          shown.push({ key: `adding-${w.id}`, id: 0, title, done: 0, total: 0, adding: true });
        }
        break;
      }
      case 'renameCardTo': {
        const [id, title] = args as [number, string];
        shown = shown.map((c) => (c.id === id && !c.adding ? { ...c, title } : c));
        break;
      }
      case 'archiveCardNow': {
        const [id] = args as [number];
        shown = shown.filter((c) => c.adding || c.id !== id);
        break;
      }
      case 'toggleItemTo': {
        const [cardId, , done] = args as [number, number, boolean];
        shown = shown.map((c) => (c.id === cardId && !c.adding
          ? { ...c, done: Math.max(0, Math.min(c.total, c.done + (done ? 1 : -1))) } : c));
        break;
      }
      case 'addItemTo': {
        const [cardId] = args as [number];
        shown = shown.map((c) => (c.id === cardId && !c.adding ? { ...c, total: c.total + 1 } : c));
        break;
      }
    }
  }
  return shown;
};

const checklistOverlay = (cardId: number, answer: Item[], writes: readonly Write[]): Item[] => {
  let shown = answer.map((i) => ({ ...i }));
  for (const w of writes) {
    if (w.answered) continue;
    const args = w.args as unknown[];
    if (args[0] !== cardId) continue;
    if (w.source === 'toggleItemTo') {
      const [, itemId, done] = args as [number, number, boolean];
      shown = shown.map((i) => (i.id === itemId && !i.adding ? { ...i, done } : i));
    } else if (w.source === 'addItemTo') {
      const [, text] = args as [number, string];
      const reply = w.reply as { id: number; text: string; done: boolean } | undefined;
      if (reply) {
        if (!shown.some((i) => i.id === reply.id && !i.adding)) {
          shown.push({ key: `item-${reply.id}`, id: reply.id, text: reply.text, done: reply.done, adding: false });
        }
      } else {
        shown.push({ key: `adding-${w.id}`, id: 0, text, done: false, adding: true });
      }
    }
  }
  return shown;
};

const archivedOverlay = (answer: Result<'archivedCards'>, writes: readonly Write[]): Result<'archivedCards'> => {
  let shown = answer.map((a) => ({ ...a }));
  for (const w of writes) {
    if (w.answered || w.source !== 'restoreCardNow') continue;
    const [id] = w.args as [number];
    shown = shown.filter((a) => a.id !== id);
  }
  return shown;
};

export const overlay: Overlay = (source, args, answer, writes) => {
  if (source === 'cardsIn') return cardsOverlay(String(args[0]), answer as Card[], writes) as never;
  if (source === 'checklistOf') return checklistOverlay(Number(args[0]), answer as Item[], writes) as never;
  if (source === 'archivedCards') return archivedOverlay(answer as Result<'archivedCards'>, writes) as never;
  return undefined;
};
