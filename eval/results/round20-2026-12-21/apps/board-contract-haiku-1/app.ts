import type { Answer, Overlay, Result, Sources } from './app.contract.d.ts';
import * as api from './src/api.js';

export const grants = '';

type Col = 'todo' | 'doing' | 'done';
type Card = { id: number; title: string; done: number; total: number };
type Item = { id: number; text: string; done: boolean };
type Archived = { id: number; title: string };
// A write still shown over a resource: its args, its reply once landed, and whether the answer was asked after it.
type Write = { source: string; args: unknown[]; reply?: any; answered: boolean; keep(): void };

const sources: Sources = {
  fetchCards: ([column]) => api.fetchCards(column as Col),
  // The card travels with the move, so a column it arrives in can show it before the server answers.
  moveCard: ([card, column, at]) => api.moveCard(card.id, column as Col, at),
  renameCard: ([id, title]) => api.renameCard(id, title),
  addCard: ([column, title]) => api.addCard(column as Col, title),
  archiveCard: ([id]) => api.archiveCard(id),
  fetchChecklist: ([id]) => api.fetchChecklist(id),
  // The trailing counts are the card's done and total after the write; the server takes only the first three.
  toggleItem: ([cardId, itemId, done]) => api.toggleItem(cardId, itemId, done),
  addItem: ([cardId, text]) => api.addItem(cardId, text),
  fetchArchived: () => api.fetchArchived(),
  restoreCard: ([id]) => api.restoreCard(id),
};

function onCards(col: string, answer: Card[], writes: Write[]): Card[] {
  let shown = [...answer];
  for (const w of writes) {
    const a = w.args as any[];
    switch (w.source) {
      case 'moveCard': {
        const card = a[0] as Card, to = a[1] as string, at = a[2] as number;
        const leaves = to !== col;
        const has = answer.some((c) => c.id === card.id);
        if (w.answered && has === leaves) w.keep();
        shown = shown.filter((c) => c.id !== card.id);
        if (!leaves) shown.splice(Math.min(at, shown.length), 0, card);
        break;
      }
      case 'renameCard': {
        const id = a[0] as number, title = a[1] as string;
        const cur = answer.find((c) => c.id === id);
        if (w.answered && cur && cur.title !== title) w.keep();
        shown = shown.map((c) => (c.id === id ? { ...c, title } : c));
        break;
      }
      case 'archiveCard': {
        const id = a[0] as number;
        if (w.answered && answer.some((c) => c.id === id)) w.keep();
        shown = shown.filter((c) => c.id !== id);
        break;
      }
      case 'addCard': {
        const to = a[0] as string, title = a[1] as string;
        if (to !== col) break;
        const landed = w.reply as { id: number } | undefined;
        if (landed && w.answered && answer.some((c) => c.id === landed.id)) break;
        if (w.answered) w.keep();
        shown.push({ id: landed ? landed.id : -1, title, done: 0, total: 0 });
        break;
      }
      case 'toggleItem':
      case 'addItem': {
        const cardId = a[0] as number;
        const doneAfter = (w.source === 'toggleItem' ? a[3] : a[2]) as number;
        const totalAfter = (w.source === 'toggleItem' ? a[4] : a[3]) as number;
        const cur = answer.find((c) => c.id === cardId);
        if (w.answered && cur && (cur.done !== doneAfter || cur.total !== totalAfter)) w.keep();
        shown = shown.map((c) => (c.id === cardId ? { ...c, done: doneAfter, total: totalAfter } : c));
        break;
      }
    }
  }
  return shown;
}

function onChecklist(cardId: number, answer: Item[], writes: Write[]): Item[] {
  let shown = [...answer];
  for (const w of writes) {
    const a = w.args as any[];
    if (w.source === 'toggleItem') {
      const itemId = a[1] as number, done = a[2] as boolean;
      if (a[0] !== cardId) continue;
      const cur = answer.find((i) => i.id === itemId);
      if (w.answered && cur && cur.done !== done) w.keep();
      shown = shown.map((i) => (i.id === itemId ? { ...i, done } : i));
    } else if (w.source === 'addItem') {
      const text = a[1] as string;
      if (a[0] !== cardId) continue;
      const landed = w.reply as Item | undefined;
      if (landed && w.answered && answer.some((i) => i.id === landed.id)) continue;
      if (w.answered) w.keep();
      shown.push({ id: landed ? landed.id : -1, text, done: false });
    }
  }
  return shown;
}

function onArchived(answer: Archived[], writes: Write[]): Archived[] {
  let shown = [...answer];
  for (const w of writes) {
    if (w.source !== 'restoreCard') continue;
    const id = (w.args as any[])[0] as number;
    if (w.answered && answer.some((x) => x.id === id)) w.keep();
    shown = shown.filter((x) => x.id !== id);
  }
  return shown;
}

// Writes show over the answer until an answer asked after them has them; a write that is declined stops showing.
export const overlay: Overlay = (source, args, answer, writes) => {
  const ws = writes as unknown as Write[];
  if (source === 'fetchCards') return onCards(args[0] as string, answer as unknown as Card[], ws) as never;
  if (source === 'fetchChecklist') return onChecklist(args[0] as number, answer as unknown as Item[], ws) as never;
  if (source === 'fetchArchived') return onArchived(answer as unknown as Archived[], ws) as never;
  return undefined;
};

export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);
