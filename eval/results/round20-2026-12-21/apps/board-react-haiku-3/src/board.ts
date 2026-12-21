import type { Card, Column, Item } from "./api.js";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const LABEL: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

export type Status = "loading" | "ready" | "error";
/** a card on the board; `id` is null while its add is still with the server */
export type BoardCard = { uid: string; id: number | null; title: string; done: number; total: number };
export type ColumnState = { status: Status; cards: BoardCard[]; error: string };
export type ListItem = { uid: string; id: number | null; text: string; done: boolean };
export type Checklist = { cardId: number; status: Status; items: ListItem[]; error: string };
export type Position = { column: Column; index: number };
export type Move = { uid: string; from: Position; to: Position };
export type Dir = "left" | "right" | "up" | "down";

export type BoardState = {
  columns: Record<Column, ColumnState>;
  selectedId: number | null;
  checklist: Checklist | null;
  moveError: string;
  addError: string;
  archiveError: string;
  renameError: string;
  itemError: string;
};

const loadingColumn: ColumnState = { status: "loading", cards: [], error: "" };

export const initialBoard: BoardState = {
  columns: { todo: loadingColumn, doing: loadingColumn, done: loadingColumn },
  selectedId: null,
  checklist: null,
  moveError: "",
  addError: "",
  archiveError: "",
  renameError: "",
  itemError: "",
};

export type Action =
  | { type: "columnLoading"; column: Column }
  | { type: "columnLoaded"; column: Column; cards: Card[] }
  | { type: "columnFailed"; column: Column; error: string }
  | { type: "moveStarted"; move: Move }
  | { type: "moveFailed"; move: Move; error: string }
  | { type: "addStarted"; uid: string; title: string }
  | { type: "addAccepted"; uid: string; id: number }
  | { type: "addFailed"; uid: string; error: string }
  | { type: "selected"; id: number }
  | { type: "renameStarted"; id: number; title: string }
  | { type: "renameFailed"; id: number; oldTitle: string; error: string }
  | { type: "archiveStarted"; id: number }
  | { type: "archiveFailed"; card: BoardCard; at: Position; error: string }
  | { type: "checklistLoaded"; cardId: number; items: Item[] }
  | { type: "checklistFailed"; cardId: number; error: string }
  | { type: "toggled"; cardId: number; itemId: number; done: boolean; delta: number; error: string }
  | { type: "itemStarted"; cardId: number; uid: string; text: string }
  | { type: "itemAccepted"; cardId: number; uid: string; item: Item }
  | { type: "itemFailed"; cardId: number; uid: string; error: string };

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function locateCard(s: BoardState, match: (c: BoardCard) => boolean): (Position & { card: BoardCard }) | null {
  for (const column of COLUMNS) {
    const cards = s.columns[column].cards;
    const index = cards.findIndex(match);
    if (index >= 0) return { column, index, card: cards[index] };
  }
  return null;
}

/** where a move button at `from` sends the card, and whether that button is greyed out; null when it is not shown */
export function moveTarget(s: BoardState, from: Position, dir: Dir): { to: Position; disabled: boolean } | null {
  if (dir === "up" || dir === "down") {
    const cards = s.columns[from.column].cards;
    const index = dir === "up" ? from.index - 1 : from.index + 1;
    if (index < 0 || index >= cards.length) return null;
    return { to: { column: from.column, index }, disabled: false };
  }
  const target: Column | undefined = COLUMNS[COLUMNS.indexOf(from.column) + (dir === "left" ? -1 : 1)];
  if (target === undefined) return null;
  const col = s.columns[target];
  const full = target === "doing" && col.cards.length >= WIP_LIMIT;
  return { to: { column: target, index: col.cards.length }, disabled: col.status !== "ready" || full };
}

function toBoardCard(c: Card): BoardCard {
  return { uid: `card-${c.id}`, id: c.id, title: c.title, done: c.done, total: c.total };
}

function toListItem(i: Item): ListItem {
  return { uid: `item-${i.id}`, id: i.id, text: i.text, done: i.done };
}

function setColumn(s: BoardState, column: Column, patch: Partial<ColumnState>): BoardState {
  return { ...s, columns: { ...s.columns, [column]: { ...s.columns[column], ...patch } } };
}

function mapCards(s: BoardState, match: (c: BoardCard) => boolean, change: (c: BoardCard) => BoardCard): BoardState {
  let next = s;
  for (const column of COLUMNS) {
    const cards = next.columns[column].cards;
    if (cards.some(match)) next = setColumn(next, column, { cards: cards.map(c => (match(c) ? change(c) : c)) });
  }
  return next;
}

function removeBy(s: BoardState, match: (c: BoardCard) => boolean): BoardState {
  const hit = locateCard(s, match);
  if (!hit) return s;
  return setColumn(s, hit.column, { cards: s.columns[hit.column].cards.filter((_, i) => i !== hit.index) });
}

function insertAt(s: BoardState, at: Position, card: BoardCard): BoardState {
  const cards = s.columns[at.column].cards;
  return setColumn(s, at.column, { cards: [...cards.slice(0, at.index), card, ...cards.slice(at.index)] });
}

function relocate(s: BoardState, match: (c: BoardCard) => boolean, to: Position): BoardState {
  const hit = locateCard(s, match);
  if (!hit) return s;
  return insertAt(removeBy(s, match), to, hit.card);
}

function setItemDone(s: BoardState, cardId: number, itemId: number, done: boolean): BoardState {
  if (s.checklist?.cardId !== cardId) return s;
  const items = s.checklist.items.map(it => (it.id === itemId ? { ...it, done } : it));
  return { ...s, checklist: { ...s.checklist, items } };
}

export function boardReducer(s: BoardState, a: Action): BoardState {
  switch (a.type) {
    case "columnLoading":
      return setColumn(s, a.column, { status: "loading", cards: [], error: "" });
    case "columnLoaded":
      return setColumn(s, a.column, { status: "ready", cards: a.cards.map(toBoardCard), error: "" });
    case "columnFailed":
      return setColumn(s, a.column, { status: "error", error: a.error });

    case "moveStarted":
      return { ...relocate(s, c => c.uid === a.move.uid, a.move.to), moveError: "" };
    case "moveFailed":
      return { ...relocate(s, c => c.uid === a.move.uid, a.move.from), moveError: a.error };

    case "addStarted":
      return {
        ...insertAt(s, { column: "todo", index: s.columns.todo.cards.length }, { uid: a.uid, id: null, title: a.title, done: 0, total: 0 }),
        addError: "",
      };
    case "addAccepted":
      return mapCards(s, c => c.uid === a.uid, c => ({ ...c, id: a.id }));
    case "addFailed":
      return { ...removeBy(s, c => c.uid === a.uid), addError: a.error };

    case "selected":
      return {
        ...s,
        selectedId: a.id,
        checklist: { cardId: a.id, status: "loading", items: [], error: "" },
        renameError: "",
        itemError: "",
      };

    case "renameStarted":
      return { ...mapCards(s, c => c.id === a.id, c => ({ ...c, title: a.title })), renameError: "" };
    case "renameFailed":
      return { ...mapCards(s, c => c.id === a.id, c => ({ ...c, title: a.oldTitle })), renameError: a.error };

    case "archiveStarted":
      return {
        ...removeBy(s, c => c.id === a.id),
        selectedId: s.selectedId === a.id ? null : s.selectedId,
        checklist: s.checklist?.cardId === a.id ? null : s.checklist,
        archiveError: "",
      };
    case "archiveFailed":
      return { ...insertAt(s, a.at, a.card), archiveError: a.error };

    case "checklistLoaded":
      if (s.checklist?.cardId !== a.cardId) return s;
      return { ...s, checklist: { cardId: a.cardId, status: "ready", items: a.items.map(toListItem), error: "" } };
    case "checklistFailed":
      if (s.checklist?.cardId !== a.cardId) return s;
      return { ...s, checklist: { cardId: a.cardId, status: "error", items: [], error: a.error } };

    case "toggled": {
      const next = mapCards(s, c => c.id === a.cardId, c => ({ ...c, done: c.done + a.delta }));
      return { ...setItemDone(next, a.cardId, a.itemId, a.done), itemError: a.error };
    }
    case "itemStarted": {
      const next = mapCards(s, c => c.id === a.cardId, c => ({ ...c, total: c.total + 1 }));
      if (s.checklist?.cardId !== a.cardId) return { ...next, itemError: "" };
      const items = [...s.checklist.items, { uid: a.uid, id: null, text: a.text, done: false }];
      return { ...next, checklist: { ...s.checklist, items }, itemError: "" };
    }
    case "itemAccepted": {
      if (s.checklist?.cardId !== a.cardId) return s;
      const items = s.checklist.items.map(it => (it.uid === a.uid ? toListItem(a.item) : it));
      return { ...s, checklist: { ...s.checklist, items } };
    }
    case "itemFailed": {
      const next = mapCards(s, c => c.id === a.cardId, c => ({ ...c, total: c.total - 1 }));
      const checklist = s.checklist?.cardId === a.cardId
        ? { ...s.checklist, items: s.checklist.items.filter(it => it.uid !== a.uid) }
        : s.checklist;
      return { ...next, checklist, itemError: a.error };
    }
  }
}
