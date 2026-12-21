// The board's data module: each source asks the backend (`src/api.js`) and answers exactly its
// shape. `overlay` lays the writes still out over the answers, so a move, an add, a rename, an
// archive, a toggle or a restore shows at once and goes away by itself when the server declines.
import type { Answer, Overlay, Result, Sources, Write } from './app.contract.d.ts';
import * as api from './src/api.js';

export const grants = '';

type Card = Result<'loadColumn'>[number];
type Item = Result<'loadChecklist'>[number];
type Archived = Result<'loadArchived'>[number];
type Column = api.Column;

const asColumn = (name: string): Column => {
  if (name === 'todo' || name === 'doing' || name === 'done') return name;
  throw new Error(`unknown column ${name}`);
};

const sources: Sources = {
  loadColumn: async ([column]) =>
    (await api.fetchCards(asColumn(column))).map((c): Card => ({
      id: c.id, title: c.title, done: c.done, total: c.total, adding: false,
    })),
  loadChecklist: async ([id]) =>
    (await api.fetchChecklist(id)).map((i): Item => ({ id: i.id, text: i.text, done: i.done, adding: false })),
  loadArchived: async () =>
    (await api.fetchArchived()).map((a): Archived => ({ id: a.id, title: a.title })),

  moveCard: async ([id, column, index]): Promise<Result<'moveCard'>> => {
    const r = await api.moveCard(id, asColumn(column), index);
    return { id: r.id, column: r.column, index: r.index };
  },
  addCard: async ([column, title]): Promise<Result<'addCard'>> => {
    const r = await api.addCard(asColumn(column), title);
    return { id: r.id, title: r.title };
  },
  renameCard: async ([id, title]): Promise<Result<'renameCard'>> => {
    const r = await api.renameCard(id, title);
    return { id: r.id, title: r.title };
  },
  archiveCard: async ([id]): Promise<Result<'archiveCard'>> => {
    const r = await api.archiveCard(id);
    return { id: r.id };
  },
  toggleItem: async ([cardId, itemId, done]): Promise<Result<'toggleItem'>> => {
    const r = await api.toggleItem(cardId, itemId, done);
    return { id: r.id, done: r.done };
  },
  addChecklistItem: async ([cardId, text]): Promise<Result<'addChecklistItem'>> => {
    const r = await api.addItem(cardId, text);
    return { id: r.id, text: r.text, done: r.done };
  },
  restoreCard: async ([id]): Promise<Result<'restoreCard'>> => {
    const r = await api.restoreCard(id);
    return { id: r.id };
  },
};
export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);

// A write not yet answered has no id from the server: it shows under a negative one of its own.
const pendingId = (w: Write) => -(w.id + 1);

/** One column's cards with the writes still out laid over them, in send order. */
function overlayColumn(column: string, answer: readonly Card[], writes: readonly Write[]): Card[] {
  let shown = answer.map((c) => ({ ...c }));
  for (const w of writes) {
    if (w.answered) continue; // the answer was asked after its reply: it already says what the server did
    switch (w.source) {
      case 'moveCard': {
        const [id, to, index, title, done, total] = w.args as [number, string, number, string, number, number];
        const at = shown.findIndex((c) => c.id === id);
        const card: Card = at >= 0 ? shown[at] : { id, title, done, total, adding: false };
        if (at >= 0) shown.splice(at, 1);
        if (to === column) shown.splice(Math.max(0, Math.min(index, shown.length)), 0, card);
        break;
      }
      case 'addCard': {
        const [to, title] = w.args as [string, string];
        if (to !== column) break;
        const reply = w.reply as Result<'addCard'> | undefined;
        if (reply) {
          if (!shown.some((c) => c.id === reply.id)) shown.push({ id: reply.id, title: reply.title, done: 0, total: 0, adding: false });
        } else {
          shown.push({ id: pendingId(w), title, done: 0, total: 0, adding: true });
        }
        break;
      }
      case 'renameCard': {
        const [id, title] = w.args as [number, string];
        shown = shown.map((c) => (c.id === id ? { ...c, title } : c));
        break;
      }
      case 'archiveCard': {
        const [id] = w.args as [number];
        shown = shown.filter((c) => c.id !== id);
        break;
      }
      case 'toggleItem': {
        const [cardId, , done] = w.args as [number, number, boolean];
        shown = shown.map((c) => (c.id === cardId
          ? { ...c, done: Math.max(0, Math.min(c.total, c.done + (done ? 1 : -1))) } : c));
        break;
      }
      case 'addChecklistItem': {
        const [cardId] = w.args as [number, string];
        shown = shown.map((c) => (c.id === cardId ? { ...c, total: c.total + 1 } : c));
        break;
      }
      default:
        break;
    }
  }
  return shown;
}

/** A card's checklist with its toggles and adds still out laid over it. */
function overlayChecklist(cardId: number, answer: readonly Item[], writes: readonly Write[]): Item[] {
  let shown = answer.map((i) => ({ ...i }));
  for (const w of writes) {
    if (w.answered) continue;
    if (w.source === 'toggleItem') {
      const [card, itemId, done] = w.args as [number, number, boolean];
      if (card === cardId) shown = shown.map((i) => (i.id === itemId ? { ...i, done } : i));
    } else if (w.source === 'addChecklistItem') {
      const [card, text] = w.args as [number, string];
      if (card !== cardId) continue;
      const reply = w.reply as Result<'addChecklistItem'> | undefined;
      if (reply) {
        if (!shown.some((i) => i.id === reply.id)) shown.push({ id: reply.id, text: reply.text, done: reply.done, adding: false });
      } else {
        shown.push({ id: pendingId(w), text, done: false, adding: true });
      }
    }
  }
  return shown;
}

/** The archive with its restores still out taken off. */
function overlayArchive(answer: readonly Archived[], writes: readonly Write[]): Archived[] {
  let shown = answer.map((a) => ({ ...a }));
  for (const w of writes) {
    if (w.answered || w.source !== 'restoreCard') continue;
    const [id] = w.args as [number];
    shown = shown.filter((a) => a.id !== id);
  }
  return shown;
}

export const overlay: Overlay = (source, args, answer, writes) => {
  if (source === 'loadColumn') return overlayColumn(args[0] as string, answer as Card[], writes) as never;
  if (source === 'loadChecklist') return overlayChecklist(args[0] as number, answer as Item[], writes) as never;
  if (source === 'loadArchived') return overlayArchive(answer as Archived[], writes) as never;
  return undefined;
};
