// Sprint board: the data module. Each source calls the backend (src/api.js) and projects its
// answer onto the declared shape; a rejection fails the resource or the write, with the
// server's message. `overlay` shows writes before their replies: the board, the checklist and
// the archive as they will be once the server has them.
import * as api from './src/api.js';
import type { Answer, Overlay, Result, Sources } from './app.contract.d.ts';

export const grants = '';

type Card = Result<'fetchCards'>[number];
type Item = Result<'fetchChecklist'>[number];
type Archived = Result<'fetchArchived'>[number];
type Column = 'todo' | 'doing' | 'done';

const column = (c: unknown): Column => {
  if (c === 'todo' || c === 'doing' || c === 'done') return c;
  throw new Error(`unknown column ${String(c)}`);
};
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));
// A rejection keeps the server's message as the failure's message.
const call = async <T>(p: () => Promise<T>): Promise<T> => {
  try {
    return await p();
  } catch (e) {
    throw new Error(message(e));
  }
};

const sources: Sources = {
  fetchCards: async ([col]): Promise<Result<'fetchCards'>> => {
    const cards = await call(() => api.fetchCards(column(col)));
    return cards.map((c) => ({ id: c.id, title: c.title, done: c.done, total: c.total, adding: false }));
  },
  moveCard: async ([id, to, index]): Promise<Result<'moveCard'>> => {
    const r = await call(() => api.moveCard(id, column(to), index));
    return { id: r?.id ?? id, column: r?.column ?? to, index: r?.index ?? index };
  },
  addCard: async ([col, title]): Promise<Result<'addCard'>> => {
    const r = await call(() => api.addCard(column(col), title));
    return { id: r.id, title: r.title ?? title };
  },
  renameCard: async ([id, title]): Promise<Result<'renameCard'>> => {
    const r = await call(() => api.renameCard(id, title));
    return { id: r?.id ?? id, title: r?.title ?? title };
  },
  archiveCard: async ([id]): Promise<Result<'archiveCard'>> => {
    const r = await call(() => api.archiveCard(id));
    return { id: r?.id ?? id };
  },
  fetchChecklist: async ([id]): Promise<Result<'fetchChecklist'>> => {
    const items = await call(() => api.fetchChecklist(id));
    return items.map((i) => ({ id: i.id, text: i.text, done: i.done, adding: false }));
  },
  toggleItem: async ([cardId, itemId, done]): Promise<Result<'toggleItem'>> => {
    const r = await call(() => api.toggleItem(cardId, itemId, done));
    return { id: r?.id ?? itemId, done: r?.done ?? done };
  },
  addItem: async ([cardId, text]): Promise<Result<'addItem'>> => {
    const r = await call(() => api.addItem(cardId, text));
    return { id: r.id, text: r.text ?? text, done: r.done ?? false };
  },
  fetchArchived: async (): Promise<Result<'fetchArchived'>> => {
    const cards = await call(() => api.fetchArchived());
    return cards.map((c) => ({ id: c.id, title: c.title }));
  },
  restoreCard: async ([id]): Promise<Result<'restoreCard'>> => {
    const r = await call(() => api.restoreCard(id));
    return { id: r?.id ?? id };
  },
};
export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);

// ---- the overlay: what each resource shows while writes are out ----

type Write = Parameters<Overlay>[3][number];

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

function overlayColumn(col: string, answer: Card[], writes: readonly Write[]): Card[] {
  let cards = answer.map((c) => ({ ...c }));
  for (const w of writes) {
    if (w.answered) continue; // this answer was asked after the reply: it has the write
    const a = w.args as unknown[];
    switch (w.source) {
      case 'moveCard': {
        const [id, to, index, , title, done, total] = a as [number, string, number, string, string, number, number];
        const here = cards.find((c) => c.id === id);
        cards = cards.filter((c) => c.id !== id);
        if (to === col) {
          const card = here ?? { id, title, done, total, adding: false };
          const at = clamp(index, 0, cards.length);
          cards = [...cards.slice(0, at), card, ...cards.slice(at)];
        }
        break;
      }
      case 'addCard': {
        const [c, title, temp] = a as [string, string, number];
        if (c !== col) break;
        const reply = w.reply as { id: number; title: string } | undefined;
        if (reply) {
          if (!cards.some((x) => x.id === reply.id)) cards.push({ id: reply.id, title: reply.title, done: 0, total: 0, adding: false });
        } else {
          cards.push({ id: temp, title, done: 0, total: 0, adding: true });
        }
        break;
      }
      case 'renameCard': {
        const [id, title] = a as [number, string];
        cards = cards.map((c) => (c.id === id ? { ...c, title } : c));
        break;
      }
      case 'archiveCard': {
        const [id] = a as [number];
        cards = cards.filter((c) => c.id !== id);
        break;
      }
      case 'toggleItem': {
        const [cardId, , done] = a as [number, number, boolean];
        cards = cards.map((c) => (c.id === cardId ? { ...c, done: clamp(c.done + (done ? 1 : -1), 0, c.total) } : c));
        break;
      }
      case 'addItem': {
        const [cardId] = a as [number];
        cards = cards.map((c) => (c.id === cardId ? { ...c, total: c.total + 1 } : c));
        break;
      }
    }
  }
  return cards;
}

function overlayChecklist(cardId: number, answer: Item[], writes: readonly Write[]): Item[] {
  let items = answer.map((i) => ({ ...i }));
  for (const w of writes) {
    if (w.answered) continue;
    const a = w.args as unknown[];
    if (a[0] !== cardId) continue;
    if (w.source === 'toggleItem') {
      const [, itemId, done] = a as [number, number, boolean];
      items = items.map((i) => (i.id === itemId ? { ...i, done } : i));
    } else if (w.source === 'addItem') {
      const [, text, temp] = a as [number, string, number];
      const reply = w.reply as { id: number; text: string; done: boolean } | undefined;
      if (reply) {
        if (!items.some((i) => i.id === reply.id)) items.push({ id: reply.id, text: reply.text, done: reply.done, adding: false });
      } else {
        items.push({ id: temp, text, done: false, adding: true });
      }
    }
  }
  return items;
}

function overlayArchive(answer: Archived[], writes: readonly Write[]): Archived[] {
  let cards = answer.map((c) => ({ ...c }));
  for (const w of writes) {
    if (w.answered || w.source !== 'restoreCard') continue;
    const [id] = w.args as [number];
    cards = cards.filter((c) => c.id !== id);
  }
  return cards;
}

export const overlay: Overlay = (source, args, answer, writes) => {
  if (source === 'fetchCards') return overlayColumn(String(args[0]), answer as Card[], writes) as never;
  if (source === 'fetchChecklist') return overlayChecklist(Number(args[0]), answer as Item[], writes) as never;
  if (source === 'fetchArchived') return overlayArchive(answer as Archived[], writes) as never;
  return undefined;
};
