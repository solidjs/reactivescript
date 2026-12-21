import * as api from './src/api.js';
import type { Column as ApiColumn } from './src/api.js';
import type { Answer, Overlay, Result, Sources } from './app.contract.d.ts';

export const grants = '';

type Card = Result<'fetchCards'>[number];
type Item = Result<'fetchChecklist'>[number];
type Archived = Result<'fetchArchived'>[number];
type Ack = Result<'moveCard'>;

// A write as the overlay sees it. `answered` means its reply landed and an answer asked
// after that is in hand, so the answer already holds it: only the writes still out are
// applied on top of the answers.
type Write = { source: string; args: readonly unknown[]; answered: boolean; reply?: unknown };

const cardOf = (c: api.Card): Card => ({ id: c.id, title: c.title, done: c.done, total: c.total });
const itemOf = (i: api.Item): Item => ({ id: i.id, text: i.text, done: i.done });

const sources: Sources = {
  fetchCards: ([column]) => api.fetchCards(column as ApiColumn).then((cs) => cs.map(cardOf)),
  moveCard: async ([id, column, index]) => ({ id: (await api.moveCard(id, column as ApiColumn, index)).id }),
  renameCard: async ([id, title]) => ({ id: (await api.renameCard(id, title)).id }),
  addCard: async ([column, title]) => ({ id: (await api.addCard(column as ApiColumn, title)).id }),
  archiveCard: async ([id]) => ({ id: (await api.archiveCard(id)).id }),
  fetchChecklist: async ([id]) => (await api.fetchChecklist(id)).map(itemOf),
  toggleItem: async ([cardId, itemId, done]) => ({ id: (await api.toggleItem(cardId, itemId, done)).id }),
  addItem: async ([cardId, text]) => ({ id: (await api.addItem(cardId, text)).id }),
  fetchArchived: async () => (await api.fetchArchived()).map((a) => ({ id: a.id, title: a.title })),
  restoreCard: async ([id]) => ({ id: (await api.restoreCard(id)).id }),
};

function columnOf(column: string, answer: Card[], writes: readonly Write[]): Card[] {
  let shown = answer.slice();
  for (const w of writes) {
    if (w.answered) continue;
    const a = w.args;
    switch (w.source) {
      case 'moveCard': {
        const [id, to, index, card] = a as [number, string, number, Card];
        shown = shown.filter((c) => c.id !== id);
        if (to === column) {
          const at = Math.min(index, shown.length);
          shown = [...shown.slice(0, at), card, ...shown.slice(at)];
        }
        break;
      }
      case 'renameCard': {
        const [id, title] = a as [number, string];
        shown = shown.map((c) => (c.id === id ? { ...c, title } : c));
        break;
      }
      case 'archiveCard': {
        const [id] = a as [number];
        shown = shown.filter((c) => c.id !== id);
        break;
      }
      case 'addCard': {
        const [col, title] = a as [string, string];
        if (col !== column) break;
        const reply = w.reply as Ack | undefined;
        shown = [...shown, { id: reply ? reply.id : -1, title, done: 0, total: 0 }];
        break;
      }
      case 'toggleItem': {
        const [cardId, , , delta] = a as [number, number, boolean, number];
        shown = shown.map((c) => (c.id === cardId ? { ...c, done: c.done + delta } : c));
        break;
      }
      case 'addItem': {
        const [cardId] = a as [number, string];
        shown = shown.map((c) => (c.id === cardId ? { ...c, total: c.total + 1 } : c));
        break;
      }
    }
  }
  return shown;
}

function checklistOf(cardId: number, answer: Item[], writes: readonly Write[]): Item[] {
  let shown = answer.slice();
  for (const w of writes) {
    if (w.answered) continue;
    const a = w.args;
    if (w.source === 'toggleItem') {
      const [id, itemId, done] = a as [number, number, boolean];
      if (id === cardId) shown = shown.map((i) => (i.id === itemId ? { ...i, done } : i));
    } else if (w.source === 'addItem') {
      const [id, text] = a as [number, string];
      if (id !== cardId) continue;
      const reply = w.reply as Ack | undefined;
      shown = [...shown, { id: reply ? reply.id : -1, text, done: false }];
    }
  }
  return shown;
}

function archivedOf(answer: Archived[], writes: readonly Write[]): Archived[] {
  let shown = answer.slice();
  for (const w of writes) {
    if (w.answered || w.source !== 'restoreCard') continue;
    const [id] = w.args as [number];
    shown = shown.filter((a) => a.id !== id);
  }
  return shown;
}

// Each write shows until its answer lands: a card moved, added, renamed, archived or
// restored, an item toggled or added, until the server's answer includes it.
export const overlay: Overlay = (source, args, answer, writes) => {
  const ws = writes as unknown as readonly Write[];
  if (source === 'fetchCards') return columnOf(args[0] as string, answer as Card[], ws) as never;
  if (source === 'fetchChecklist') return checklistOf(args[0] as number, answer as Item[], ws) as never;
  if (source === 'fetchArchived') return archivedOf(answer as Archived[], ws) as never;
  return undefined;
};

export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);
