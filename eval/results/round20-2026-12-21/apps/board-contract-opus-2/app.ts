// The board's data module: each source asks src/api.js, the overlay shows writes before the
// server answers them, and declined writes come back as replies ({ ok: false }) so the view
// can say why while the overlay drops what they showed.
import * as api from './src/api.js';
import type { Answer, Overlay, Result, Sources } from './app.contract.d.ts';

export const grants = '';

type Card = Result<'loadColumn'>[number];
type Item = Result<'loadChecklist'>[number];
type Archived = Result<'loadArchived'>[number];
type Ack = Result<'moveCardTo'>;
type Column = 'todo' | 'doing' | 'done';
type Kind = 'move' | 'add' | 'rename' | 'archive' | 'item' | 'restore';

const asColumn = (c: string): Column => {
  if (c === 'todo' || c === 'doing' || c === 'done') return c;
  throw failure(`unknown column ${c}`);
};

const messageOf = (e: unknown): string =>
  e instanceof Error ? e.message : typeof e === 'string' ? e : 'something went wrong';

/** an error whose `reason` the view shows as is (`failure(x).reason`) */
function failure(message: string): Error {
  const e = new Error(message) as Error & { reason: string };
  e.reason = message;
  return e;
}

// The newest send of each kind seen, and the latest refusal of each kind with the newest send
// seen when it came. The view shows a refusal only while its kind's counter still matches.
const seen: Record<Kind, number> = { move: 0, add: 0, rename: 0, archive: 0, item: 0, restore: 0 };
const refusals: Record<Kind, { message: string; seq: number }> = {
  move: { message: '', seq: 0 },
  add: { message: '', seq: 0 },
  rename: { message: '', seq: 0 },
  archive: { message: '', seq: 0 },
  item: { message: '', seq: 0 },
  restore: { message: '', seq: 0 },
};

/** run one write of a kind: its reply, or its refusal recorded and answered as a reply */
async function write(kind: Kind, seq: number, run: () => Promise<number>): Promise<Ack> {
  seen[kind] = Math.max(seen[kind], seq);
  try {
    const id = await run();
    return { ok: true, error: '', id };
  } catch (e) {
    const message = messageOf(e);
    refusals[kind] = { message, seq: seen[kind] };
    return { ok: false, error: message, id: 0 };
  }
}

async function read<T>(ask: () => Promise<T>): Promise<T> {
  try {
    return await ask();
  } catch (e) {
    throw failure(messageOf(e));
  }
}

const sources: Sources = {
  loadColumn: ([column]) =>
    read(() => api.fetchCards(asColumn(column))).then((cards): Card[] =>
      cards.map((c) => ({ id: c.id, title: c.title, done: c.done, total: c.total, adding: false }))),
  loadChecklist: ([id]) =>
    read(() => api.fetchChecklist(id)).then((items): Item[] =>
      items.map((i) => ({ id: i.id, text: i.text, done: i.done, adding: false }))),
  loadArchived: () =>
    read(() => api.fetchArchived()).then((rows): Archived[] => rows.map((a) => ({ id: a.id, title: a.title }))),
  lastErrors: (): Result<'lastErrors'> => ({
    move: refusals.move.message, moveSeq: refusals.move.seq,
    add: refusals.add.message, addSeq: refusals.add.seq,
    rename: refusals.rename.message, renameSeq: refusals.rename.seq,
    archive: refusals.archive.message, archiveSeq: refusals.archive.seq,
    item: refusals.item.message, itemSeq: refusals.item.seq,
    restore: refusals.restore.message, restoreSeq: refusals.restore.seq,
  }),

  moveCardTo: ([seq, id, _title, _done, _total, to, index]) =>
    write('move', seq, async () => (await api.moveCard(id, asColumn(to), index)).id),
  renameCardTo: ([seq, id, title]) => write('rename', seq, async () => (await api.renameCard(id, title)).id),
  addCardTo: ([seq, title]) => write('add', seq, async () => (await api.addCard('todo', title)).id),
  archiveCardNow: ([seq, id]) => write('archive', seq, async () => (await api.archiveCard(id)).id),
  toggleItemNow: ([seq, cardId, itemId, done]) =>
    write('item', seq, async () => (await api.toggleItem(cardId, itemId, done)).id),
  addItemNow: ([seq, cardId, text]) => write('item', seq, async () => (await api.addItem(cardId, text)).id),
  restoreCardNow: ([seq, id]) => write('restore', seq, async () => (await api.restoreCard(id)).id),
};

export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);

// ---- the overlay: writes shown before the server has them ----

type Write = Parameters<Overlay>[3][number];

/** a write still to show: not declined, and not yet in an answer asked after its reply */
const showing = (w: Write): boolean => {
  if (w.answered) return false;
  const reply = w.reply as Ack | undefined;
  return !reply || reply.ok;
};
const replyId = (w: Write): number | undefined => {
  const reply = w.reply as Ack | undefined;
  return reply && reply.ok ? reply.id : undefined;
};

function overlayColumn(column: string, answer: Card[], writes: readonly Write[]): Card[] {
  let cards = answer.map((c) => ({ ...c }));
  let pendingAdds = 0;
  for (const w of writes) {
    if (!showing(w)) continue;
    switch (w.source) {
      case 'moveCardTo': {
        const [, id, title, done, total, to, index] = (w.args as unknown) as [number, number, string, number, number, string, number];
        const at = cards.findIndex((c) => c.id === id && !c.adding);
        const card = at >= 0 ? cards.splice(at, 1)[0] : { id, title, done, total, adding: false };
        if (to === column) cards.splice(Math.max(0, Math.min(index, cards.length)), 0, card);
        break;
      }
      case 'renameCardTo': {
        const [, id, title] = (w.args as unknown) as [number, number, string];
        cards = cards.map((c) => (c.id === id && !c.adding ? { ...c, title } : c));
        break;
      }
      case 'addCardTo': {
        if (column !== 'todo') break;
        const [, title] = (w.args as unknown) as [number, string];
        const id = replyId(w);
        pendingAdds += 1;
        if (id !== undefined && cards.some((c) => c.id === id && !c.adding)) break;
        cards.push(id === undefined
          ? { id: -pendingAdds, title, done: 0, total: 0, adding: true }
          : { id, title, done: 0, total: 0, adding: false });
        break;
      }
      case 'archiveCardNow': {
        const [, id] = (w.args as unknown) as [number, number];
        cards = cards.filter((c) => c.adding || c.id !== id);
        break;
      }
      case 'toggleItemNow': {
        const [, cardId, , done] = (w.args as unknown) as [number, number, number, boolean];
        cards = cards.map((c) => (c.id === cardId && !c.adding
          ? { ...c, done: Math.max(0, Math.min(c.total, c.done + (done ? 1 : -1))) }
          : c));
        break;
      }
      case 'addItemNow': {
        const [, cardId] = (w.args as unknown) as [number, number];
        cards = cards.map((c) => (c.id === cardId && !c.adding ? { ...c, total: c.total + 1 } : c));
        break;
      }
    }
  }
  return cards;
}

function overlayChecklist(cardId: number, answer: Item[], writes: readonly Write[]): Item[] {
  let items = answer.map((i) => ({ ...i }));
  let pendingAdds = 0;
  for (const w of writes) {
    if (!showing(w)) continue;
    if (w.source === 'toggleItemNow') {
      const [, card, itemId, done] = (w.args as unknown) as [number, number, number, boolean];
      if (card !== cardId) continue;
      items = items.map((i) => (i.id === itemId && !i.adding ? { ...i, done } : i));
    } else if (w.source === 'addItemNow') {
      const [, card, text] = (w.args as unknown) as [number, number, string];
      if (card !== cardId) continue;
      const id = replyId(w);
      pendingAdds += 1;
      if (id !== undefined && items.some((i) => i.id === id && !i.adding)) continue;
      items.push(id === undefined
        ? { id: -pendingAdds, text, done: false, adding: true }
        : { id, text, done: false, adding: false });
    }
  }
  return items;
}

function overlayArchive(answer: Archived[], writes: readonly Write[]): Archived[] {
  let rows = answer.map((a) => ({ ...a }));
  for (const w of writes) {
    if (!showing(w) || w.source !== 'restoreCardNow') continue;
    const [, id] = (w.args as unknown) as [number, number];
    rows = rows.filter((a) => a.id !== id);
  }
  return rows;
}

export const overlay: Overlay = (source, args, answer, writes) => {
  if (source === 'loadColumn') return overlayColumn(String(args[0]), answer as Card[], writes) as never;
  if (source === 'loadChecklist') return overlayChecklist(Number(args[0]), answer as Item[], writes) as never;
  if (source === 'loadArchived') return overlayArchive(answer as Archived[], writes) as never;
  return undefined;
};
