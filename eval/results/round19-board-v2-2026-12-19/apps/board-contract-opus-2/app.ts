// The board's data module: each source calls the backend (src/api.js) and projects its answer
// onto the declared shape; `overlay` lays the writes still out over the columns, the checklist
// and the archive, so each shows at once and goes back by itself if the server declines it.
import type { Answer, Overlay, Result, Sources, Write } from './app.contract.d.ts';
import * as api from './src/api.js';

export const grants = '';

type Card = Result<'fetchCards'>[number];
type Item = Result<'fetchChecklist'>[number];
type Archived = Result<'fetchArchived'>[number];
type Column = 'todo' | 'doing' | 'done';

const column = (c: string): Column => {
  if (c === 'todo' || c === 'doing' || c === 'done') return c;
  throw new Error(`unknown column ${c}`);
};

const sources: Sources = {
  fetchCards: async ([col]) => (await api.fetchCards(column(col))).map((c): Card => ({
    key: `c${c.id}`, id: c.id, title: c.title, done: c.done, total: c.total, adding: false,
  })),
  moveCard: async ([id, to, index]): Promise<Result<'moveCard'>> => {
    const r = await api.moveCard(id, column(to), index);
    return { id: r.id, column: r.column, index: r.index };
  },
  renameCard: async ([id, title]): Promise<Result<'renameCard'>> => {
    const r = await api.renameCard(id, title);
    return { id: r.id, title: r.title };
  },
  addCard: async ([col, title]): Promise<Result<'addCard'>> => {
    const r = await api.addCard(column(col), title);
    return { id: r.id, title: r.title };
  },
  archiveCard: async ([id]): Promise<Result<'archiveCard'>> => ({ id: (await api.archiveCard(id)).id }),
  fetchChecklist: async ([id]) => (await api.fetchChecklist(id)).map((i): Item => ({
    key: `i${i.id}`, id: i.id, text: i.text, done: i.done, adding: false,
  })),
  toggleItem: async ([cardId, itemId, done]): Promise<Result<'toggleItem'>> => {
    const r = await api.toggleItem(cardId, itemId, done);
    return { id: r.id, done: r.done };
  },
  addItem: async ([cardId, text]): Promise<Result<'addItem'>> => {
    const r = await api.addItem(cardId, text);
    return { id: r.id, text: r.text, done: r.done };
  },
  fetchArchived: async () => (await api.fetchArchived()).map((a): Archived => ({ id: a.id, title: a.title })),
  restoreCard: async ([id]): Promise<Result<'restoreCard'>> => ({ id: (await api.restoreCard(id)).id }),
};
export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);

// A write whose reply has landed and whose resource was asked again after it is in the
// answer already; laying it over again would count it twice.
const live = (writes: readonly Write[]) => writes.filter((w) => !w.answered);

function overColumn(col: string, answer: Card[], writes: readonly Write[]): Card[] {
  let shown = answer.map((c) => ({ ...c }));
  for (const w of live(writes)) {
    switch (w.source) {
      case 'moveCard': {
        const [id, to, index, title, done, total] = w.args;
        const was = shown.find((c) => c.id === id && !c.adding);
        shown = shown.filter((c) => c.adding || c.id !== id);
        if (to === col) {
          const card: Card = was ?? { key: `c${id}`, id, title, done, total, adding: false };
          const settled = shown.filter((c) => !c.adding).length;
          shown.splice(Math.max(0, Math.min(index, settled)), 0, card);
        }
        break;
      }
      case 'renameCard': {
        const [id, title] = w.args;
        shown = shown.map((c) => (c.id === id && !c.adding ? { ...c, title } : c));
        break;
      }
      case 'archiveCard': {
        const [id] = w.args;
        shown = shown.filter((c) => c.adding || c.id !== id);
        break;
      }
      case 'addCard': {
        const [to, title] = w.args;
        if (to !== col) break;
        if (w.reply) {
          const id = w.reply.id;
          if (!shown.some((c) => c.id === id && !c.adding)) {
            shown.push({ key: `c${id}`, id, title: w.reply.title, done: 0, total: 0, adding: false });
          }
        } else {
          shown.push({ key: `new${w.id}`, id: 0, title, done: 0, total: 0, adding: true });
        }
        break;
      }
      case 'toggleItem': {
        const [cardId, , done] = w.args;
        shown = shown.map((c) => (c.id === cardId && !c.adding
          ? { ...c, done: Math.max(0, Math.min(c.total, c.done + (done ? 1 : -1))) } : c));
        break;
      }
      case 'addItem': {
        const [cardId] = w.args;
        shown = shown.map((c) => (c.id === cardId && !c.adding ? { ...c, total: c.total + 1 } : c));
        break;
      }
      default:
        break;
    }
  }
  return shown;
}

function overChecklist(cardId: number, answer: Item[], writes: readonly Write[]): Item[] {
  let shown = answer.map((i) => ({ ...i }));
  for (const w of live(writes)) {
    if (w.source === 'toggleItem') {
      const [card, itemId, done] = w.args;
      if (card !== cardId) continue;
      shown = shown.map((i) => (i.id === itemId && !i.adding ? { ...i, done } : i));
    } else if (w.source === 'addItem') {
      const [card, text] = w.args;
      if (card !== cardId) continue;
      if (w.reply) {
        const r = w.reply;
        if (!shown.some((i) => i.id === r.id && !i.adding)) {
          shown.push({ key: `i${r.id}`, id: r.id, text: r.text, done: r.done, adding: false });
        }
      } else {
        shown.push({ key: `new${w.id}`, id: 0, text, done: false, adding: true });
      }
    }
  }
  return shown;
}

function overArchive(answer: Archived[], writes: readonly Write[]): Archived[] {
  let shown = answer.map((a) => ({ ...a }));
  for (const w of live(writes)) {
    if (w.source === 'restoreCard') {
      const [id] = w.args;
      shown = shown.filter((a) => a.id !== id);
    }
  }
  return shown;
}

export const overlay: Overlay = (source, args, answer, writes) => {
  if (source === 'fetchCards') {
    const [col] = args as [string];
    return overColumn(col, answer as Card[], writes) as never;
  }
  if (source === 'fetchChecklist') {
    const [cardId] = args as [number];
    return overChecklist(cardId, answer as Item[], writes) as never;
  }
  if (source === 'fetchArchived') return overArchive(answer as Archived[], writes) as never;
  return undefined;
};
