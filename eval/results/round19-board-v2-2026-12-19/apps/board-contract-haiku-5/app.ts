import * as api from './src/api.js';
import type { Answer, Overlay, Result, Sources } from './app.contract.d.ts';

export const grants = '';

type Card = Result<'fetchCards'>[number];
type Item = Result<'fetchChecklist'>[number];
type Archived = Result<'fetchArchived'>[number];
type Column = api.Column;

// The data module's answers. A write's reply carries only the fields its shape declares.
const sources: Sources = {
  fetchCards: ([column]) => api.fetchCards(column as Column),
  fetchChecklist: ([id]) => api.fetchChecklist(id),
  fetchArchived: () => api.fetchArchived(),
  moveCard: async ([id, column, index]) => {
    const r = await api.moveCard(id, column as Column, index);
    return { id: r.id };
  },
  addCard: async ([column, title]) => {
    const r = await api.addCard(column as Column, title);
    return { id: r.id, title: r.title };
  },
  renameCard: async ([id, title]) => {
    const r = await api.renameCard(id, title);
    return { id: r.id, title: r.title };
  },
  archiveCard: async ([id]) => ({ id: (await api.archiveCard(id)).id }),
  toggleItem: async ([cardId, itemId, done]) => ({ id: (await api.toggleItem(cardId, itemId, done)).id }),
  addItem: ([cardId, text]) => api.addItem(cardId, text),
  restoreCard: async ([id]) => ({ id: (await api.restoreCard(id)).id }),
};

export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);

// Writes shown before their replies. A card or item still in the air has a negative id (never on the server).
// A write stops showing once a fresh answer includes it; while the answer lacks it, keep() goes on showing it.
const pendingId = (k: number) => -(k + 1);

function columnOverlay(col: string, list: Card[], writes: Parameters<Overlay>[3]): Card[] {
  let shown = [...list];
  writes.forEach((w, k) => {
    switch (w.source) {
      case 'moveCard': {
        const [id, to, index, title, done, total] = w.args as [number, Column, number, string, number, number];
        const present = shown.some((c) => c.id === id);
        if (to === col) {
          if (w.answered && present) return;   // the fresh answer already has it here
          shown = shown.filter((c) => c.id !== id);
          shown.splice(Math.min(index, shown.length), 0, { id, title, done, total });
          if (w.answered) w.keep();
        } else {
          if (w.answered && !present) return;  // the fresh answer has moved it away
          shown = shown.filter((c) => c.id !== id);
          if (w.answered) w.keep();
        }
        return;
      }
      case 'renameCard': {
        const [id, title] = w.args as [number, string];
        const hit = shown.find((c) => c.id === id);
        if (!hit || (w.answered && hit.title === title)) return;
        shown = shown.map((c) => (c.id === id ? { ...c, title } : c));
        if (w.answered) w.keep();
        return;
      }
      case 'archiveCard': {
        const [id] = w.args as [number];
        const present = shown.some((c) => c.id === id);
        if (!present) return;
        shown = shown.filter((c) => c.id !== id);
        if (w.answered) w.keep();
        return;
      }
      case 'toggleItem': {
        // The answer does not carry items, so the card's count moves by the change until a fresh answer is in.
        const [cardId, , done, was] = w.args as [number, number, boolean, boolean];
        if (w.answered || done === was) return;
        shown = shown.map((c) => (c.id === cardId ? { ...c, done: c.done + (done ? 1 : -1) } : c));
        return;
      }
      case 'addItem': {
        const [cardId] = w.args as [number, string];
        if (w.answered) return;
        shown = shown.map((c) => (c.id === cardId ? { ...c, total: c.total + 1 } : c));
        return;
      }
      case 'addCard': {
        const [to, title] = w.args as [string, string];
        if (to !== col) return;
        const reply = w.reply;
        if (reply) {
          if (w.answered && shown.some((c) => c.id === reply.id)) return;
          shown = [...shown, { id: reply.id, title: reply.title, done: 0, total: 0 }];
          if (w.answered) w.keep();
        } else {
          shown = [...shown, { id: pendingId(k), title, done: 0, total: 0 }];
        }
        return;
      }
      default:
        return;
    }
  });
  return shown;
}

function checklistOverlay(cardId: number, list: Item[], writes: Parameters<Overlay>[3]): Item[] {
  let shown = [...list];
  writes.forEach((w, k) => {
    if (w.source === 'toggleItem') {
      const [id, itemId, done] = w.args as [number, number, boolean, boolean];
      if (id !== cardId || w.answered) return;
      shown = shown.map((i) => (i.id === itemId ? { ...i, done } : i));
    } else if (w.source === 'addItem') {
      const [id, text] = w.args as [number, string];
      if (id !== cardId) return;
      const reply = w.reply;
      if (reply) {
        if (w.answered && shown.some((i) => i.id === reply.id)) return;
        shown = [...shown, { id: reply.id, text: reply.text, done: reply.done }];
        if (w.answered) w.keep();
      } else {
        shown = [...shown, { id: pendingId(k), text, done: false }];
      }
    }
  });
  return shown;
}

function archiveOverlay(list: Archived[], writes: Parameters<Overlay>[3]): Archived[] {
  let shown = [...list];
  for (const w of writes) {
    if (w.source !== 'restoreCard') continue;
    const [id] = w.args as [number];
    const present = shown.some((a) => a.id === id);
    if (w.answered && !present) continue;
    shown = shown.filter((a) => a.id !== id);
    if (w.answered) w.keep();
  }
  return shown;
}

export const overlay: Overlay = (source, args, answer, writes) => {
  if (source === 'fetchCards') {
    const col = args[0] as string;
    return columnOverlay(col, answer as Card[], writes) as never;
  }
  if (source === 'fetchChecklist') return checklistOverlay(args[0] as number, answer as Item[], writes) as never;
  if (source === 'fetchArchived') return archiveOverlay(answer as Archived[], writes) as never;
  return undefined;
};
