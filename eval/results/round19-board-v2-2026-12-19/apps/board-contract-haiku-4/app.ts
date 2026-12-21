import * as api from './src/api.js';
import type { Answer, Overlay, Sources } from './app.contract.d.ts';

export const grants = '';

type Column = 'todo' | 'doing' | 'done';
type CardRow = { id: number; title: string; done: number; total: number; adding: boolean };
type ItemRow = { id: number; text: string; done: boolean; adding: boolean };
type ArchivedRow = { id: number; title: string };
type Write = { source: string; args: unknown[]; reply?: { id: number }; answered: boolean; keep(): void };

// A refused call fails its read or write; its message is the reason the view shows.
async function call<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    throw Object.assign(new Error(reason), { reason });
  }
}

const sources: Sources = {
  loadColumn: async ([column]) =>
    (await call(api.fetchCards(column as Column))).map(c => ({ id: c.id, title: c.title, done: c.done, total: c.total, adding: false })),
  loadChecklist: async ([cardId]) =>
    (await call(api.fetchChecklist(cardId))).map(i => ({ id: i.id, text: i.text, done: i.done, adding: false })),
  loadArchived: async () =>
    (await call(api.fetchArchived())).map(a => ({ id: a.id, title: a.title })),
  moveCard: async ([id, column, index]) =>
    ({ id: (await call(api.moveCard(id, column as Column, index))).id }),
  renameCard: async ([id, title]) =>
    ({ id: (await call(api.renameCard(id, title))).id }),
  addCard: async ([column, title]) =>
    ({ id: (await call(api.addCard(column as Column, title))).id }),
  archiveCard: async ([id]) =>
    ({ id: (await call(api.archiveCard(id))).id }),
  toggleItem: async ([cardId, itemId, done]) =>
    ({ id: (await call(api.toggleItem(cardId, itemId, done))).id }),
  addItem: async ([cardId, text]) =>
    ({ id: (await call(api.addItem(cardId, text))).id }),
  restoreCard: async ([id]) =>
    ({ id: (await call(api.restoreCard(id))).id }),
};

export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);

// The board's shown columns: the server's answer with each write still in the air folded over it, in send order.
// A declined write drops out by itself, so a card goes back where it was. Pending adds and items get negative ids.
function columnView(column: string, base: CardRow[], writes: Write[]): CardRow[] {
  let list = base.map(c => ({ ...c }));
  writes.forEach((w, k) => {
    const a = w.args;
    if (w.source === 'moveCard') {
      const [id, to, index, title, done, total] = a as [number, string, number, string, number, number];
      list = list.filter(c => c.id !== id);
      if (to === column) list.splice(Math.min(index, list.length), 0, { id, title, done, total, adding: false });
    } else if (w.source === 'renameCard') {
      const [id, title] = a as [number, string];
      list = list.map(c => (c.id === id ? { ...c, title } : c));
    } else if (w.source === 'archiveCard') {
      const [id] = a as [number];
      list = list.filter(c => c.id !== id);
    } else if (w.source === 'addCard') {
      const [to, title] = a as [string, string];
      if (to !== column) return;
      if (w.reply) {
        const id = w.reply.id;
        list = list.filter(c => c.id !== id);
        list.push({ id, title, done: 0, total: 0, adding: false });
      } else {
        list.push({ id: -(k + 1), title, done: 0, total: 0, adding: true });
      }
    } else if (w.source === 'toggleItem') {
      const [cardId, , done] = a as [number, number, boolean];
      list = list.map(c => (c.id === cardId ? { ...c, done: Math.max(0, c.done + (done ? 1 : -1)) } : c));
    } else if (w.source === 'addItem') {
      const [cardId] = a as [number, string];
      list = list.map(c => (c.id === cardId ? { ...c, total: c.total + 1 } : c));
    }
  });
  return list;
}

function checklistView(cardId: number, base: ItemRow[], writes: Write[]): ItemRow[] {
  let items = base.map(i => ({ ...i }));
  writes.forEach((w, k) => {
    const a = w.args;
    if (w.source === 'toggleItem') {
      const [id, itemId, done] = a as [number, number, boolean];
      if (id === cardId) items = items.map(i => (i.id === itemId ? { ...i, done } : i));
    } else if (w.source === 'addItem') {
      const [id, text] = a as [number, string];
      if (id !== cardId) return;
      if (w.reply) {
        const itemId = w.reply.id;
        items = items.filter(i => i.id !== itemId);
        items.push({ id: itemId, text, done: false, adding: false });
      } else {
        items.push({ id: -(k + 1), text, done: false, adding: true });
      }
    }
  });
  return items;
}

function archivedView(base: ArchivedRow[], writes: Write[]): ArchivedRow[] {
  let list = base.map(a => ({ ...a }));
  for (const w of writes) {
    if (w.source === 'restoreCard') {
      const [id] = w.args as [number];
      list = list.filter(a => a.id !== id);
    }
  }
  return list;
}

export const overlay: Overlay = (source, args, answer, writes) => {
  const ws = writes as unknown as Write[];
  if (source === 'loadColumn') return columnView(args[0] as string, answer as CardRow[], ws) as never;
  if (source === 'loadChecklist') return checklistView(args[0] as number, answer as ItemRow[], ws) as never;
  if (source === 'loadArchived') return archivedView(answer as ArchivedRow[], ws) as never;
  return undefined;
};
