// The board as data: server-confirmed cards and checklists, plus the operations
// the user has started and the server has not yet answered. What the screen
// shows is the confirmed data with those operations replayed on top, so a
// declined operation simply stops being replayed and the screen goes back.

export type Column = "todo" | "doing" | "done";
export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAME: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

export type Dir = "left" | "right" | "up" | "down";
export const DIRS: readonly Dir[] = ["left", "right", "up", "down"];

export type Card = {
  /** stable React key */
  key: string;
  /** null while the server has not yet answered the card's addition */
  id: number | null;
  title: string;
  column: Column;
  done: number;
  total: number;
  /** taken off the board by a pending archive */
  hidden: boolean;
};

export type Item = {
  key: string;
  /** null while the server has not yet answered the item's addition */
  id: number | null;
  text: string;
  done: boolean;
};

export type OpBody =
  | { kind: "move"; id: number; column: Column; index: number }
  | { kind: "rename"; id: number; title: string }
  | { kind: "archive"; id: number }
  | { kind: "add"; title: string }
  | { kind: "toggle"; cardId: number; itemId: number; done: boolean }
  | { kind: "addItem"; cardId: number; text: string };

export type Op = {
  opId: number;
  body: OpBody;
  accepted: boolean;
  /** the id the server gave an accepted addition */
  resultId: number | null;
};

export type Data = { cards: Card[]; items: Record<number, Item[]> };

/** Puts `card` into `column` at `index` among that column's visible cards; an index past the end means the bottom. */
export function place(cards: Card[], card: Card, column: Column, index: number): Card[] {
  const rest = cards.filter(c => c.key !== card.key);
  const visible = rest.filter(c => c.column === column && !c.hidden);
  const moved: Card = { ...card, column };
  const at =
    index < visible.length
      ? rest.indexOf(visible[index])
      : visible.length > 0
        ? rest.indexOf(visible[visible.length - 1]) + 1
        : rest.length;
  return [...rest.slice(0, at), moved, ...rest.slice(at)];
}

export function apply(data: Data, op: Op): Data {
  const b = op.body;
  switch (b.kind) {
    case "move": {
      const card = data.cards.find(c => c.id === b.id);
      return card ? { ...data, cards: place(data.cards, card, b.column, b.index) } : data;
    }
    case "rename":
      return { ...data, cards: data.cards.map(c => (c.id === b.id ? { ...c, title: b.title } : c)) };
    case "archive":
      return { ...data, cards: data.cards.map(c => (c.id === b.id ? { ...c, hidden: true } : c)) };
    case "add": {
      if (op.resultId !== null && data.cards.some(c => c.id === op.resultId)) return data;
      const card: Card = {
        key: `n${op.opId}`,
        id: op.resultId,
        title: b.title,
        column: "todo",
        done: 0,
        total: 0,
        hidden: false,
      };
      return { ...data, cards: place(data.cards, card, "todo", Infinity) };
    }
    case "toggle": {
      const list: Item[] | undefined = data.items[b.cardId];
      if (!list) return data;
      return {
        ...data,
        items: { ...data.items, [b.cardId]: list.map(i => (i.id === b.itemId ? { ...i, done: b.done } : i)) },
      };
    }
    case "addItem": {
      const list: Item[] | undefined = data.items[b.cardId];
      if (!list) return data;
      if (op.resultId !== null && list.some(i => i.id === op.resultId)) return data;
      const item: Item = { key: `n${op.opId}`, id: op.resultId, text: b.text, done: false };
      return { ...data, items: { ...data.items, [b.cardId]: [...list, item] } };
    }
  }
}

export function project(data: Data, ops: Op[]): Data {
  return ops.reduce<Data>((d, op) => apply(d, op), data);
}

/** The cards the board shows: not archived, with checklist counts where a checklist is known. */
export function shownCards(data: Data): Card[] {
  return data.cards
    .filter(c => !c.hidden)
    .map(c => {
      const list: Item[] | undefined = c.id === null ? undefined : data.items[c.id];
      return list ? { ...c, done: list.filter(i => i.done).length, total: list.length } : c;
    });
}

export type Target = { column: Column; index: number };

/** Where a move button sends a card, or null when there is nowhere to go. `index` is as the server takes it. */
export function moveTarget(cards: Card[], id: number, dir: Dir): Target | null {
  const card = cards.find(c => c.id === id);
  if (!card) return null;
  if (dir === "up" || dir === "down") {
    const column = cards.filter(c => c.column === card.column);
    const at = column.indexOf(card);
    const to = dir === "up" ? at - 1 : at + 1;
    return to >= 0 && to < column.length ? { column: card.column, index: to } : null;
  }
  const next = COLUMNS.indexOf(card.column) + (dir === "right" ? 1 : -1);
  if (next < 0 || next >= COLUMNS.length) return null;
  const column = COLUMNS[next];
  return { column, index: cards.filter(c => c.column === column).length };
}

/** True when moving the card to `target` would take Doing past its limit. */
export function wipBlocked(cards: Card[], id: number, target: Target): boolean {
  if (target.column !== "doing") return false;
  const card = cards.find(c => c.id === id);
  return card?.column !== "doing" && cards.filter(c => c.column === "doing").length >= WIP_LIMIT;
}

export function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
