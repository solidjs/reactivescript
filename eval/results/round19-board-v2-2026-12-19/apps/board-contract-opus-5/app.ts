// The board's data module: each source calls the backend (src/api.js), and `overlay` lays the
// writes still out over what the server last said, so a write shows at once and goes back
// by itself when the server declines it (the runner drops a failed write and asks again).
import type { Answer, Overlay, Result, Sources, Write } from './app.contract.d.ts';
import * as api from './src/api.js';

export const grants = '';

type Card = Result<'fetchCards'>[number];
type Item = Result<'fetchChecklist'>[number];
type Archived = Result<'fetchArchived'>[number];
type Column = 'todo' | 'doing' | 'done';

const COLUMNS: readonly string[] = ['todo', 'doing', 'done'];
const asColumn = (c: string): Column => {
  if (!COLUMNS.includes(c)) throw refusal(new Error(`unknown column ${c}`));
  return c as Column;
};

/** A failed load: its message is the server's, kept as the failure's `reason` for the view. */
function refusal(e: unknown): Error {
  const message = e instanceof Error ? e.message : String(e);
  const err = new Error(message) as Error & { reason: string };
  err.reason = message;
  return err;
}

const num = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const list = (v: unknown, what: string): unknown[] => {
  if (!Array.isArray(v)) throw new Error(`${what}: the server's answer is not a list`);
  return v;
};
const rec = (v: unknown): Record<string, unknown> => (v !== null && typeof v === 'object' ? (v as Record<string, unknown>) : {});

const toCard = (v: unknown): Card => {
  const r = rec(v);
  return { id: num(r.id), title: str(r.title), done: num(r.done), total: num(r.total) };
};
const toItem = (v: unknown): Item => {
  const r = rec(v);
  return { id: num(r.id), text: str(r.text), done: r.done === true };
};

/** The last card the server showed for each id, so a card moved into a column can be drawn there. */
const known = new Map<number, Card>();

async function call<T>(p: () => Promise<T>): Promise<T> {
  try {
    return await p();
  } catch (e) {
    throw refusal(e);
  }
}

// Declined writes, newest per kind, for the view's error lines. `latest` is the number of the
// last write of each kind sent: a decline is stamped with it, and the view shows it only while
// no write of that kind has started since.
type Declined = Result<'fetchDeclined'>[number];
const latest = new Map<string, number>();
const declines = new Map<string, Declined>();

/** Sends a write: a decline is a reply (`ok: false`), so the overlay drops it and the view says why. */
async function write<T>(kind: string, seq: number, p: () => Promise<unknown>, ok: (r: Record<string, unknown>) => T, no: () => T): Promise<T> {
  latest.set(kind, Math.max(latest.get(kind) ?? 0, seq));
  try {
    return ok(rec(await p()));
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    declines.set(kind, { kind, at: latest.get(kind) ?? seq, message });
    return no();
  }
}

const sources: Sources = {
  fetchCards: async ([column]) => {
    const cards = list(await call(() => api.fetchCards(asColumn(column))), 'fetchCards').map(toCard);
    for (const c of cards) known.set(c.id, c);
    return cards;
  },
  fetchChecklist: async ([id]) => list(await call(() => api.fetchChecklist(id)), 'fetchChecklist').map(toItem),
  fetchArchived: async () =>
    list(await call(() => api.fetchArchived()), 'fetchArchived').map((v): Archived => {
      const r = rec(v);
      return { id: num(r.id), title: str(r.title) };
    }),
  fetchDeclined: () => [...declines.values()].map((d) => ({ ...d })),

  moveCard: ([id, column, index, seq]) =>
    write<Result<'moveCard'>>('move', seq, () => api.moveCard(id, asColumn(column), index),
      (r) => ({ ok: true, id: num(r.id, id), column: str(r.column, column), index: num(r.index, index) }),
      () => ({ ok: false, id, column, index })),
  addCard: ([column, title, seq]) =>
    write<Result<'addCard'>>('add', seq, () => api.addCard(asColumn(column), title),
      (r) => {
        if (typeof r.id !== 'number' || !Number.isFinite(r.id)) throw new Error('the server sent no id');
        return { ok: true, id: r.id, title: str(r.title, title) };
      },
      () => ({ ok: false, id: 0, title })),
  renameCard: ([id, title, seq]) =>
    write<Result<'renameCard'>>('rename', seq, () => api.renameCard(id, title),
      (r) => ({ ok: true, id: num(r.id, id), title: str(r.title, title) }),
      () => ({ ok: false, id, title })),
  archiveCard: ([id, seq]) =>
    write<Result<'archiveCard'>>('archive', seq, () => api.archiveCard(id), (r) => ({ ok: true, id: num(r.id, id) }), () => ({ ok: false, id })),
  toggleItem: ([cardId, itemId, done, seq]) =>
    write<Result<'toggleItem'>>('item', seq, () => api.toggleItem(cardId, itemId, done),
      (r) => ({ ok: true, id: num(r.id, itemId), done: typeof r.done === 'boolean' ? r.done : done }),
      () => ({ ok: false, id: itemId, done })),
  addItem: ([cardId, text, seq]) =>
    write<Result<'addItem'>>('item', seq, () => api.addItem(cardId, text),
      (r) => {
        if (typeof r.id !== 'number' || !Number.isFinite(r.id)) throw new Error('the server sent no id');
        return { ok: true, item: { id: r.id, text: str(r.text, text), done: r.done === true } };
      },
      () => ({ ok: false, item: { id: 0, text, done: false } })),
  restoreCard: ([id, seq]) =>
    write<Result<'restoreCard'>>('restore', seq, () => api.restoreCard(id), (r) => ({ ok: true, id: num(r.id, id) }), () => ({ ok: false, id })),
};
export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);

// ---- What the board shows while writes are out ----

/** A write still to show: not yet in the answer, and not declined. */
const showing = (w: Write): boolean => !w.answered && !(w.reply && (w.reply as { ok: boolean }).ok === false);

/** A temporary id for a card or item the server has not numbered yet: negative, one per write. */
const tempId = (w: Write): number => -(w.id + 1);

/** A write's effect on one card's title or counts. */
function touch(card: Card, w: Write): Card {
  switch (w.source) {
    case 'renameCard': {
      const [id, title] = w.args as unknown as [number, string];
      return id === card.id ? { ...card, title } : card;
    }
    case 'toggleItem': {
      const [id, , done] = w.args as unknown as [number, number, boolean];
      if (id !== card.id) return card;
      const next = card.done + (done ? 1 : -1);
      return { ...card, done: Math.max(0, Math.min(card.total, next)) };
    }
    case 'addItem': {
      const [id] = w.args as unknown as [number, string];
      return id === card.id ? { ...card, total: card.total + 1 } : card;
    }
    default:
      return card;
  }
}

function overlayColumn(column: string, answer: Card[], writes: readonly Write[]): Card[] {
  let shown = answer.map((c) => ({ ...c }));
  const live = writes.filter(showing);
  live.forEach((w, n) => {
    switch (w.source) {
      case 'moveCard': {
        const [id, to, index] = w.args as unknown as [number, string, number];
        const here = shown.find((c) => c.id === id);
        shown = shown.filter((c) => c.id !== id);
        if (to !== column) return;
        let card = here;
        if (!card) {
          // It comes from another column: draw it as the server last showed it, with the earlier writes on it.
          card = { ...(known.get(id) ?? { id, title: '', done: 0, total: 0 }) };
          for (const before of live.slice(0, n)) card = touch(card, before);
        }
        const at = Math.max(0, Math.min(index, shown.length));
        shown = [...shown.slice(0, at), card, ...shown.slice(at)];
        return;
      }
      case 'archiveCard': {
        const [id] = w.args as unknown as [number];
        shown = shown.filter((c) => c.id !== id);
        return;
      }
      case 'addCard': {
        const [to, title] = w.args as unknown as [string, string];
        if (to !== column) return;
        const reply = w.reply as Result<'addCard'> | undefined;
        if (reply && shown.some((c) => c.id === reply.id)) return; // the answer has it already
        shown.push(reply ? { id: reply.id, title: reply.title, done: 0, total: 0 } : { id: tempId(w), title, done: 0, total: 0 });
        return;
      }
      default:
        shown = shown.map((c) => touch(c, w));
    }
  });
  return shown;
}

function overlayChecklist(cardId: number, answer: Item[], writes: readonly Write[]): Item[] {
  let shown = answer.map((i) => ({ ...i }));
  for (const w of writes) {
    if (!showing(w)) continue;
    if (w.source === 'toggleItem') {
      const [id, itemId, done] = w.args as unknown as [number, number, boolean];
      if (id === cardId) shown = shown.map((i) => (i.id === itemId ? { ...i, done } : i));
    } else if (w.source === 'addItem') {
      const [id, text] = w.args as unknown as [number, string];
      if (id !== cardId) continue;
      const reply = w.reply as Result<'addItem'> | undefined;
      if (reply && shown.some((i) => i.id === reply.item.id)) continue;
      shown.push(reply ? { ...reply.item } : { id: tempId(w), text, done: false });
    }
  }
  return shown;
}

export const overlay: Overlay = (source, args, answerValue, writes) => {
  if (source === 'fetchCards') {
    const [column] = args as [string];
    return overlayColumn(column, answerValue as Card[], writes) as never;
  }
  if (source === 'fetchChecklist') {
    const [cardId] = args as [number];
    return overlayChecklist(cardId, answerValue as Item[], writes) as never;
  }
  if (source === 'fetchArchived') {
    const gone = new Set(writes.filter((w) => showing(w) && w.source === 'restoreCard').map((w) => (w.args as unknown as [number])[0]));
    return (answerValue as Archived[]).filter((a) => !gone.has(a.id)) as never;
  }
  return undefined;
};
