import type { Card, Column, Item } from "./api";

export const COLUMNS: Column[] = ["todo", "doing", "done"];
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

/** a card as shown; `temp` marks a card the server has not answered yet */
export type ViewCard = Card & { temp?: number };
export type ViewItem = Item & { temp?: number };

export type ColState =
  | { status: "loading"; seq: number }
  | { status: "error"; seq: number; message: string }
  | { status: "ok"; seq: number; cards: ViewCard[] };

export type ChecklistState =
  | { cardId: number; seq: number; status: "loading" }
  | { cardId: number; seq: number; status: "error"; message: string }
  | { cardId: number; seq: number; status: "ok"; items: ViewItem[] };

export type View = { cols: Record<Column, ColState>; checklist: ChecklistState | null };

export type Op =
  | { kind: "move"; key: number; id: number; to: Column; index: number }
  | { kind: "add"; key: number; title: string }
  | { kind: "rename"; key: number; id: number; title: string }
  | { kind: "archive"; key: number; id: number }
  | { kind: "toggle"; key: number; cardId: number; itemId: number; done: boolean; delta: number }
  | { kind: "addItem"; key: number; cardId: number; text: string };

/** what the server answered for an op, when it is applied as accepted */
export type Answer = { card?: { id: number; title: string }; item?: Item } | undefined;

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

const realCount = (cards: ViewCard[]) => cards.filter(c => c.temp === undefined).length;

function mapCards(view: View, fn: (cards: ViewCard[]) => ViewCard[]): View {
  const cols = { ...view.cols };
  for (const c of COLUMNS) {
    const s = cols[c];
    if (s.status === "ok") cols[c] = { ...s, cards: fn(s.cards) };
  }
  return { ...view, cols };
}

function mapCard(view: View, id: number, fn: (card: ViewCard) => ViewCard): View {
  return mapCards(view, cards => cards.map(c => (c.temp === undefined && c.id === id ? fn(c) : c)));
}

/**
 * Applies an op to a view. Without an answer the op is shown as pending; with one it is applied as the server
 * accepted it. Ops whose card is gone (someone else changed the board) leave the view as it is.
 */
export function applyOp(view: View, op: Op, answer?: Answer): View {
  switch (op.kind) {
    case "move": {
      let moving: ViewCard | undefined;
      for (const c of COLUMNS) {
        const s = view.cols[c];
        if (s.status === "ok") moving ??= s.cards.find(k => k.temp === undefined && k.id === op.id);
      }
      const target = view.cols[op.to];
      if (!moving || target.status !== "ok") return view;
      const card = moving;
      const removed = mapCards(view, cards => cards.filter(k => k !== card));
      const t = removed.cols[op.to];
      if (t.status !== "ok") return view;
      const at = Math.max(0, Math.min(op.index, realCount(t.cards)));
      const cards = [...t.cards.slice(0, at), card, ...t.cards.slice(at)];
      return { ...removed, cols: { ...removed.cols, [op.to]: { ...t, cards } } };
    }
    case "add": {
      const todo = view.cols.todo;
      if (todo.status !== "ok") return view;
      if (answer) {
        const added = answer.card;
        if (!added) return view;
        if (COLUMNS.some(c => { const s = view.cols[c]; return s.status === "ok" && s.cards.some(k => k.temp === undefined && k.id === added.id); })) return view;
        const card: ViewCard = { id: added.id, title: added.title, done: 0, total: 0 };
        const at = realCount(todo.cards);
        return { ...view, cols: { ...view.cols, todo: { ...todo, cards: [...todo.cards.slice(0, at), card, ...todo.cards.slice(at)] } } };
      }
      const card: ViewCard = { id: -op.key, title: op.title, done: 0, total: 0, temp: op.key };
      return { ...view, cols: { ...view.cols, todo: { ...todo, cards: [...todo.cards, card] } } };
    }
    case "rename":
      return mapCard(view, op.id, c => ({ ...c, title: op.title }));
    case "archive": {
      const next = mapCards(view, cards => cards.filter(k => k.temp !== undefined || k.id !== op.id));
      return next;
    }
    case "toggle": {
      let delta = op.delta;
      let checklist = view.checklist;
      if (checklist && checklist.cardId === op.cardId && checklist.status === "ok") {
        const item = checklist.items.find(i => i.temp === undefined && i.id === op.itemId);
        if (item) {
          delta = (op.done ? 1 : 0) - (item.done ? 1 : 0);
          checklist = { ...checklist, items: checklist.items.map(i => (i === item ? { ...i, done: op.done } : i)) };
        }
      }
      const next = mapCard(view, op.cardId, c => ({ ...c, done: Math.max(0, Math.min(c.total, c.done + delta)) }));
      return { ...next, checklist };
    }
    case "addItem": {
      let checklist = view.checklist;
      if (checklist && checklist.cardId === op.cardId && checklist.status === "ok") {
        const items = checklist.items;
        if (answer) {
          const added = answer.item;
          if (added && !items.some(i => i.temp === undefined && i.id === added.id)) {
            const at = items.filter(i => i.temp === undefined).length;
            checklist = { ...checklist, items: [...items.slice(0, at), { id: added.id, text: added.text, done: added.done }, ...items.slice(at)] };
          }
        } else {
          checklist = { ...checklist, items: [...items, { id: -op.key, text: op.text, done: false, temp: op.key }] };
        }
      }
      const next = mapCard(view, op.cardId, c => ({ ...c, total: c.total + 1 }));
      return { ...next, checklist };
    }
  }
}

/** where a card is on the board as shown */
export function locate(view: View, id: number): { column: Column; card: ViewCard; index: number; count: number } | null {
  for (const column of COLUMNS) {
    const s = view.cols[column];
    if (s.status !== "ok") continue;
    const real = s.cards.filter(c => c.temp === undefined);
    const index = real.findIndex(c => c.id === id);
    if (index >= 0) return { column, card: real[index], index, count: real.length };
  }
  return null;
}
