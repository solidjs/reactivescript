import type { Card, Column } from "../api.js";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_TITLES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
/** Doing holds at most this many cards; the server enforces it too. */
export const WIP_LIMIT = 3;

export type Dir = "left" | "right" | "up" | "down";
export type CardView = { key: string; id?: number; title: string; done: number; total: number };
export type ColumnState = { status: "loading" | "loaded" | "error"; cards: CardView[]; error?: string; request: number };
export type Columns = Record<Column, ColumnState>;
export type Place = { column: Column; index: number };

export const toCardView = (card: Card): CardView => ({
  key: `c${card.id}`,
  id: card.id,
  title: card.title,
  done: card.done,
  total: card.total,
});

export function locate(columns: Columns, id: number): (Place & { card: CardView }) | undefined {
  for (const column of COLUMNS) {
    const index = columns[column].cards.findIndex((c) => c.id === id);
    if (index >= 0) return { column, index, card: columns[column].cards[index]! };
  }
  return undefined;
}

export function updateColumn(columns: Columns, column: Column, patch: Partial<ColumnState>): Columns {
  return { ...columns, [column]: { ...columns[column], ...patch } };
}

export function updateCard(columns: Columns, id: number, patch: Partial<CardView>): Columns {
  const here = locate(columns, id);
  if (!here) return columns;
  const cards = columns[here.column].cards.map((c, i) => (i === here.index ? { ...c, ...patch } : c));
  return updateColumn(columns, here.column, { cards });
}

export function takeAt(columns: Columns, place: Place): { columns: Columns; card: CardView } {
  const cards = columns[place.column].cards;
  const card = cards[place.index]!;
  return { columns: updateColumn(columns, place.column, { cards: cards.filter((_, i) => i !== place.index) }), card };
}

export function insertAt(columns: Columns, place: Place, card: CardView): Columns {
  const cards = [...columns[place.column].cards];
  cards.splice(Math.min(place.index, cards.length), 0, card);
  return updateColumn(columns, place.column, { cards });
}

/** Where a card's move button sends it, or undefined when there is nowhere to go (the button is not shown). */
export function planMove(columns: Columns, cardId: number, dir: Dir): { from: Place; to: Place } | undefined {
  const here = locate(columns, cardId);
  if (!here) return undefined;
  const from = { column: here.column, index: here.index };
  const ci = COLUMNS.indexOf(here.column);
  switch (dir) {
    case "left":
    case "right": {
      const next = COLUMNS[dir === "left" ? ci - 1 : ci + 1];
      if (!next) return undefined;
      return { from, to: { column: next, index: columns[next].cards.length } };
    }
    case "up":
      if (here.index === 0) return undefined;
      return { from, to: { column: here.column, index: here.index - 1 } };
    case "down":
      if (here.index >= columns[here.column].cards.length - 1) return undefined;
      return { from, to: { column: here.column, index: here.index + 1 } };
  }
}

/** A planned move can be made now: the target column is on screen and Doing has room. */
export function canMove(columns: Columns, plan: { from: Place; to: Place }): boolean {
  if (columns[plan.to.column].status !== "loaded") return false;
  if (plan.to.column === "doing" && plan.from.column !== "doing" && columns.doing.cards.length >= WIP_LIMIT) return false;
  return true;
}

export function applyMove(columns: Columns, plan: { from: Place; to: Place }): Columns {
  const { columns: without, card } = takeAt(columns, plan.from);
  return insertAt(without, plan.to, card);
}
