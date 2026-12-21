import * as api from './src/api.js';
import type { Answer, Overlay, Result, Sources } from './app.contract.d.ts';

export const grants = '';

type Column = 'todo' | 'doing' | 'done';
type Card = Result<'fetchCards'>[number];
type Item = Result<'fetchChecklist'>[number];
type Archived = Result<'fetchArchived'>[number];
// A write as the overlay sees it. Once its reply has landed and an answer was asked after that,
// `answered` is true: the overlay keeps showing the write only while that answer does not show it.
type Write = { source: string; args: unknown[]; reply?: unknown; answered: boolean; keep(): void };

const replyId = (w: Write): number | undefined => (w.reply as { id: number } | undefined)?.id;

// Whether the write is still to be applied on top of `answer`. An unanswered write always is; an
// answered one is kept only while the answer does not yet show it, so a stale write never
// outlives the server's own answer (and a page opened again starts from the server).
function applies(w: Write, reflected: boolean): boolean {
  if (!w.answered) return true;
  if (reflected) return false;
  w.keep();
  return true;
}

// The board's column: the server's cards with the writes still out, replayed in send order.
// Negative ids mark an add the server has not answered yet.
function columnCards(column: string, shown: Card[], writes: Write[]): Card[] {
  let list = [...shown];
  let pendingAdds = 0;
  for (const w of writes) {
    const a = w.args;
    switch (w.source) {
      case 'moveCard': {
        const [id, dest, index, title, done, total] = a as [number, Column, number, string, number, number];
        const here = list.findIndex((c) => c.id === id);
        const reflected = dest === column ? here === index : here === -1;
        if (!applies(w, reflected)) break;
        list = list.filter((c) => c.id !== id);
        if (dest === column) {
          const at = Math.min(index, list.length);
          list = [...list.slice(0, at), { id, title, done, total }, ...list.slice(at)];
        }
        break;
      }
      case 'addCard': {
        const [dest, title] = a as [Column, string];
        if (dest !== column) break;
        const id = replyId(w);
        if (id === undefined) {
          list = [...list, { id: -(++pendingAdds), title, done: 0, total: 0 }];
        } else if (applies(w, list.some((c) => c.id === id))) {
          if (!list.some((c) => c.id === id)) list = [...list, { id, title, done: 0, total: 0 }];
        }
        break;
      }
      case 'renameCard': {
        const [id, title] = a as [number, string];
        if (!applies(w, list.some((c) => c.id === id && c.title === title))) break;
        list = list.map((c) => (c.id === id ? { ...c, title } : c));
        break;
      }
      case 'archiveCard': {
        const [id] = a as [number];
        if (!applies(w, !list.some((c) => c.id === id))) break;
        list = list.filter((c) => c.id !== id);
        break;
      }
      case 'toggleItem':
      case 'addItem': {
        // The counts are absolute (computed when sent), so applying them again is harmless.
        const cardId = a[0] as number;
        const doneAfter = (w.source === 'toggleItem' ? a[3] : a[2]) as number;
        const totalAfter = (w.source === 'toggleItem' ? a[4] : a[3]) as number;
        const mine = list.find((c) => c.id === cardId);
        const reflected = !mine || (mine.done === doneAfter && mine.total === totalAfter);
        if (!applies(w, reflected)) break;
        list = list.map((c) => (c.id === cardId ? { ...c, done: doneAfter, total: totalAfter } : c));
        break;
      }
    }
  }
  return list;
}

// The checklist of one card, with the writes still out.
function itemsFor(cardId: number, shown: Item[], writes: Write[]): Item[] {
  let list = [...shown];
  let pendingAdds = 0;
  for (const w of writes) {
    if (w.args[0] !== cardId) continue;
    if (w.source === 'toggleItem') {
      const [, itemId, done] = w.args as [number, number, boolean];
      const item = list.find((i) => i.id === itemId);
      if (!applies(w, !item || item.done === done)) continue;
      list = list.map((i) => (i.id === itemId ? { ...i, done } : i));
    } else if (w.source === 'addItem') {
      const [, text] = w.args as [number, string];
      const id = replyId(w);
      if (id === undefined) {
        list = [...list, { id: -(++pendingAdds), text, done: false }];
      } else if (applies(w, list.some((i) => i.id === id))) {
        if (!list.some((i) => i.id === id)) list = [...list, { id, text, done: false }];
      }
    }
  }
  return list;
}

// The archive: cards archived this visit go on top, restored ones come off.
function archivedFor(shown: Archived[], writes: Write[]): Archived[] {
  let list = [...shown];
  for (const w of writes) {
    const a = w.args;
    if (w.source === 'archiveCard') {
      const [id, title] = a as [number, string];
      const has = list.some((r) => r.id === id);
      if (!applies(w, has)) continue;
      if (!has) list = [{ id, title }, ...list];
    } else if (w.source === 'restoreCard') {
      const [id] = a as [number];
      if (!applies(w, !list.some((r) => r.id === id))) continue;
      list = list.filter((r) => r.id !== id);
    }
  }
  return list;
}

export const overlay: Overlay = (source, args, answer, writes) => {
  const ws = writes as unknown as Write[];
  if (source === 'fetchCards') return columnCards(args[0] as string, answer as Card[], ws) as never;
  if (source === 'fetchChecklist') return itemsFor(args[0] as number, answer as Item[], ws) as never;
  if (source === 'fetchArchived') return archivedFor(answer as Archived[], ws) as never;
  return undefined;
};

const sources: Sources = {
  fetchCards: (args) =>
    api.fetchCards(args[0] as Column).then((cards) => cards.map(({ id, title, done, total }) => ({ id, title, done, total }))),
  fetchChecklist: (args) =>
    api.fetchChecklist(args[0] as number).then((items) => items.map(({ id, text, done }) => ({ id, text, done }))),
  fetchArchived: () => api.fetchArchived().then((rows) => rows.map(({ id, title }) => ({ id, title }))),
  moveCard: (args) => api.moveCard(args[0] as number, args[1] as Column, args[2] as number).then(({ id }) => ({ id })),
  addCard: (args) => api.addCard(args[0] as Column, args[1] as string).then(({ id }) => ({ id })),
  renameCard: (args) => api.renameCard(args[0] as number, args[1] as string).then(({ id }) => ({ id })),
  archiveCard: (args) => api.archiveCard(args[0] as number).then(({ id }) => ({ id })),
  restoreCard: (args) => api.restoreCard(args[0] as number).then(({ id }) => ({ id })),
  toggleItem: (args) =>
    api.toggleItem(args[0] as number, args[1] as number, args[2] as boolean).then(({ id }) => ({ id })),
  addItem: (args) => api.addItem(args[0] as number, args[1] as string).then(({ id }) => ({ id })),
};

export const answer: Answer = (source, args, store, storage, native) => sources[source](args, store, storage, native);
