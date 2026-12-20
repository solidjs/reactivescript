import type { Answer, Overlay, Result, Sources, Write } from './app.contract.d.ts';
import * as api from './src/api.js';

// The board's data: every read asks the shared server, and every write answers a
// shaped reply, `ok: false` with the server's message when it declines.
export const grants = '';

type Column = 'todo' | 'doing' | 'done';
type Card = Result<'loadColumn'>[number];
type Item = Result<'loadChecklist'>[number];

const columnOf = (c: string): Column => {
  if (c === 'todo' || c === 'doing' || c === 'done') return c;
  throw new Error(`unknown column ${c}`);
};
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const sources: Sources = {
  loadColumn: async ([column]): Promise<Result<'loadColumn'>> =>
    (await api.fetchCards(columnOf(column))).map((c) => ({
      id: c.id, title: c.title, done: c.done, total: c.total, adding: false,
    })),
  loadChecklist: async ([id]): Promise<Result<'loadChecklist'>> =>
    (await api.fetchChecklist(id)).map((i) => ({ id: i.id, text: i.text, done: i.done, adding: false })),
  loadArchived: async (): Promise<Result<'loadArchived'>> =>
    (await api.fetchArchived()).map((a) => ({ id: a.id, title: a.title })),

  // The title and counts travel with a move so the column it lands in can show the card
  // before the server answers; the server is asked only the move itself.
  moveCard: async ([id, column, index]): Promise<Result<'moveCard'>> => {
    try {
      await api.moveCard(id, columnOf(column), index);
      return { ok: true, error: '', id };
    } catch (e) {
      return { ok: false, error: message(e), id };
    }
  },
  renameCard: async ([id, title]): Promise<Result<'renameCard'>> => {
    try {
      await api.renameCard(id, title);
      return { ok: true, error: '', id };
    } catch (e) {
      return { ok: false, error: message(e), id };
    }
  },
  addCard: async ([column, title]): Promise<Result<'addCard'>> => {
    try {
      const c = await api.addCard(columnOf(column), title);
      return { ok: true, error: '', id: c.id, title: c.title };
    } catch (e) {
      return { ok: false, error: message(e), id: 0, title };
    }
  },
  archiveCard: async ([id]): Promise<Result<'archiveCard'>> => {
    try {
      await api.archiveCard(id);
      return { ok: true, error: '', id };
    } catch (e) {
      return { ok: false, error: message(e), id };
    }
  },
  toggleItem: async ([card, itemId, done]): Promise<Result<'toggleItem'>> => {
    try {
      const r = await api.toggleItem(card, itemId, done);
      return { ok: true, error: '', card, id: r.id, text: '', done: r.done };
    } catch (e) {
      return { ok: false, error: message(e), card, id: itemId, text: '', done };
    }
  },
  addItem: async ([card, text]): Promise<Result<'addItem'>> => {
    try {
      const r = await api.addItem(card, text);
      return { ok: true, error: '', card, id: r.id, text: r.text, done: r.done };
    } catch (e) {
      return { ok: false, error: message(e), card, id: 0, text, done: false };
    }
  },
  restoreCard: async ([id]): Promise<Result<'restoreCard'>> => {
    try {
      await api.restoreCard(id);
      return { ok: true, error: '', id };
    } catch (e) {
      return { ok: false, error: message(e), id };
    }
  },
};
export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);

// ---- Optimistic writes ----------------------------------------------------------
// Each resource shows its answer with the writes the server hasn't reflected in it yet:
// those still out, and those accepted whose answer was asked before the reply. A declined
// write (`ok: false`) shows nowhere, so the screen goes back the moment it is declined.

const declined = (w: Write): boolean => {
  const r = w.reply as { ok?: boolean } | undefined;
  return r !== undefined && r.ok === false;
};
const live = (w: Write): boolean => !w.answered && !declined(w);
// A key for a card or item still being added: negative, so it never meets a server id.
const tempId = (w: Write): number => -(w.id + 1);
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

function overlayColumn(column: string, answer: Card[], writes: readonly Write[]): Card[] {
  let shown = answer.map((c) => ({ ...c }));
  // Cards that moved into this column, with the send that put them here: a count
  // change sent before that move (an earlier id) is already in the card it carried.
  const movedIn = new Map<number, number>();
  writes.forEach((w) => {
    if (!live(w)) return;
    switch (w.source) {
      case 'moveCard': {
        const [id, to, index, title, done, total] = w.args as [number, string, number, string, number, number];
        const at = shown.findIndex((c) => c.id === id);
        const card = at >= 0 ? shown[at] : { id, title, done, total, adding: false };
        if (at >= 0) shown.splice(at, 1);
        if (to === column) {
          shown.splice(clamp(index, 0, shown.length), 0, card);
          if (at < 0) movedIn.set(id, w.id);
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
      case 'addCard': {
        const [to, title] = w.args as [string, string];
        if (to !== column) break;
        const r = w.reply as { id: number; title: string } | undefined;
        if (r) {
          if (!shown.some((c) => c.id === r.id)) shown.push({ id: r.id, title: r.title, done: 0, total: 0, adding: false });
        } else {
          shown.push({ id: tempId(w), title, done: 0, total: 0, adding: true });
        }
        break;
      }
      case 'toggleItem': {
        const [card, , done] = w.args as [number, number, boolean];
        const since = movedIn.get(card);
        if (since !== undefined && since > w.id) break;
        shown = shown.map((c) => (c.id === card ? { ...c, done: clamp(c.done + (done ? 1 : -1), 0, c.total) } : c));
        break;
      }
      case 'addItem': {
        const [card] = w.args;
        const since = movedIn.get(card);
        if (since !== undefined && since > w.id) break;
        shown = shown.map((c) => (c.id === card ? { ...c, total: c.total + 1 } : c));
        break;
      }
    }
  });
  return shown;
}

function overlayChecklist(cardId: number, answer: Item[], writes: readonly Write[]): Item[] {
  let shown = answer.map((i) => ({ ...i }));
  writes.forEach((w) => {
    if (!live(w)) return;
    if (w.source === 'toggleItem') {
      const [card, itemId, done] = w.args as [number, number, boolean];
      if (card === cardId) shown = shown.map((i) => (i.id === itemId ? { ...i, done } : i));
    } else if (w.source === 'addItem') {
      const [card, text] = w.args as [number, string];
      if (card !== cardId) return;
      const r = w.reply as { id: number; text: string; done: boolean } | undefined;
      if (r) {
        if (!shown.some((i) => i.id === r.id)) shown.push({ id: r.id, text: r.text, done: r.done, adding: false });
      } else {
        shown.push({ id: tempId(w), text, done: false, adding: true });
      }
    }
  });
  return shown;
}

function overlayArchive(answer: Result<'loadArchived'>, writes: readonly Write[]): Result<'loadArchived'> {
  let shown = [...answer];
  for (const w of writes) {
    if (!live(w) || w.source !== 'restoreCard') continue;
    const [id] = w.args as [number];
    shown = shown.filter((a) => a.id !== id);
  }
  return shown;
}

export const overlay: Overlay = (source, args, answer, writes) => {
  if (!writes.length) return undefined;
  if (source === 'loadColumn') return overlayColumn(String(args[0]), answer as Card[], writes) as never;
  if (source === 'loadChecklist') return overlayChecklist(Number(args[0]), answer as Item[], writes) as never;
  if (source === 'loadArchived') return overlayArchive(answer as Result<'loadArchived'>, writes) as never;
  return undefined;
};
