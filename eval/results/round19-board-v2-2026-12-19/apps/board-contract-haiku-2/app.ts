import type { Answer, Overlay, Result, Sources, Write } from './app.contract.d.ts';
import * as api from './src/api.js';

export const grants = '';

type Column = 'todo' | 'doing' | 'done';
type Ack = Result<'moveCard'>;
type NewId = Result<'addCard'>;
type Card = Result<'fetchCards'>['cards'][number];
type CardsAnswer = Result<'fetchCards'>;
type ChecklistAnswer = Result<'fetchChecklist'>;
type ArchiveAnswer = Result<'fetchArchived'>;

const failure = (e: unknown): string => (e instanceof Error ? e.message : String(e));
/** a refusal or a failure is a reply (ok: false), so the write lands and its overlay drops it */
const ack = async (call: () => Promise<unknown>): Promise<Ack> => {
  try {
    await call();
    return { ok: true, error: '' };
  } catch (e) {
    return { ok: false, error: failure(e) };
  }
};

const sources: Sources = {
  fetchCards: async ([column]): Promise<CardsAnswer> => {
    try {
      const cards = await api.fetchCards(column as Column);
      return { ok: true, error: '', cards: cards.map((c) => ({ ...c, column, adding: false })) };
    } catch (e) {
      return { ok: false, error: failure(e), cards: [] };
    }
  },
  moveCard: ([id, column, index]) => ack(() => api.moveCard(id, column as Column, index)),
  renameCard: ([id, title]) => ack(() => api.renameCard(id, title)),
  addCard: async ([column, title]): Promise<NewId> => {
    try {
      const card = await api.addCard(column as Column, title);
      return { ok: true, error: '', id: card.id };
    } catch (e) {
      return { ok: false, error: failure(e), id: 0 };
    }
  },
  archiveCard: ([id]) => ack(() => api.archiveCard(id)),
  fetchChecklist: async ([cardId]): Promise<ChecklistAnswer> => {
    try {
      const items = await api.fetchChecklist(cardId);
      return { ok: true, error: '', items: items.map((i) => ({ ...i, adding: false })) };
    } catch (e) {
      return { ok: false, error: failure(e), items: [] };
    }
  },
  toggleItem: ([cardId, itemId, done]) => ack(() => api.toggleItem(cardId, itemId, done)),
  addItem: async ([cardId, text]): Promise<NewId> => {
    try {
      const item = await api.addItem(cardId, text);
      return { ok: true, error: '', id: item.id };
    } catch (e) {
      return { ok: false, error: failure(e), id: 0 };
    }
  },
  fetchArchived: async (): Promise<ArchiveAnswer> => {
    try {
      return { ok: true, error: '', cards: await api.fetchArchived() };
    } catch (e) {
      return { ok: false, error: failure(e), cards: [] };
    }
  },
  restoreCard: ([id]) => ack(() => api.restoreCard(id)),
};

export const answer: Answer = (source, args, store, storage, native) => sources[source](args, store, storage, native);

// The overlay. Every write carries the page's visit as its last argument, so a write from an
// earlier visit is ignored; a refused write (ok: false) shows nothing; the rest are replayed on
// the server's answer, in send order. A write is kept (keep) while it is applied, so it stays
// until the server's answer is reloaded and it is no longer needed.
const shown = (w: Write, visit: unknown): boolean => w.args[w.args.length - 1] === visit;
const refused = (w: Write): boolean => w.reply !== undefined && !(w.reply as { ok: boolean }).ok;
const landedId = (w: Write): number => (w.reply as { id: number }).id;

function boardOverlay(args: readonly unknown[], answer: CardsAnswer, writes: readonly Write[]): CardsAnswer {
  if (!answer.ok) return answer;
  const column = args[0] as Column, visit = args[1];
  let cards: Card[] = answer.cards.map((c) => ({ ...c }));
  const withCount = (id: number, done: number, total: number) => cards.map((c) => (c.id === id ? { ...c, done, total } : c));
  writes.forEach((w, n) => {
    if (!shown(w, visit) || refused(w)) return;
    const a = w.args as unknown[];
    switch (w.source) {
      case 'moveCard': {
        const [id, to, index, title, done, total] = a as [number, Column, number, string, number, number];
        cards = cards.filter((c) => c.id !== id);
        if (to === column) cards.splice(Math.min(index, cards.length), 0, { id, title, done, total, column, adding: false });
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
        const [cardId, , , cardDone, cardTotal] = a as [number, number, boolean, number, number];
        cards = withCount(cardId, cardDone, cardTotal);
        break;
      }
      case 'addItem': {
        const [cardId, , cardDone, cardTotal] = a as [number, string, number, number];
        cards = withCount(cardId, cardDone, cardTotal);
        break;
      }
      case 'addCard': {
        const [target, title] = a as [Column, string];
        if (target !== column) return;
        if (w.reply === undefined) cards.push({ id: -(n + 1), title, done: 0, total: 0, column, adding: true });
        else if (!cards.some((c) => c.id === landedId(w))) cards.push({ id: landedId(w), title, done: 0, total: 0, column, adding: false });
        break;
      }
      default:
        return;
    }
    if (w.answered) w.keep();
  });
  return { ...answer, cards };
}

function checklistOverlay(args: readonly unknown[], answer: ChecklistAnswer, writes: readonly Write[]): ChecklistAnswer {
  if (!answer.ok) return answer;
  const [cardId, visit] = args;
  let items: Result<'fetchChecklist'>['items'] = answer.items.map((i) => ({ ...i }));
  writes.forEach((w, n) => {
    if (w.args[0] !== cardId || !shown(w, visit) || refused(w)) return;
    const a = w.args as unknown[];
    switch (w.source) {
      case 'toggleItem': {
        const [, itemId, done] = a as [number, number, boolean];
        items = items.map((i) => (i.id === itemId ? { ...i, done } : i));
        break;
      }
      case 'addItem': {
        const text = a[1] as string;
        if (w.reply === undefined) items.push({ id: -(n + 1), text, done: false, adding: true });
        else if (!items.some((i) => i.id === landedId(w))) items.push({ id: landedId(w), text, done: false, adding: false });
        break;
      }
      default:
        return;
    }
    if (w.answered) w.keep();
  });
  return { ...answer, items };
}

function archiveOverlay(args: readonly unknown[], answer: ArchiveAnswer, writes: readonly Write[]): ArchiveAnswer {
  if (!answer.ok) return answer;
  const visit = args[0];
  let cards = answer.cards.map((c) => ({ ...c }));
  writes.forEach((w) => {
    if (w.source !== 'restoreCard' || !shown(w, visit) || refused(w)) return;
    const id = w.args[0] as number;
    cards = cards.filter((c) => c.id !== id);
    if (w.answered) w.keep();
  });
  return { ...answer, cards };
}

export const overlay: Overlay = ((source: string, args: readonly unknown[], answer: unknown, writes: readonly Write[]) => {
  switch (source) {
    case 'fetchCards':
      return boardOverlay(args, answer as CardsAnswer, writes);
    case 'fetchChecklist':
      return checklistOverlay(args, answer as ChecklistAnswer, writes);
    case 'fetchArchived':
      return archiveOverlay(args, answer as ArchiveAnswer, writes);
    default:
      return undefined;
  }
}) as never;
