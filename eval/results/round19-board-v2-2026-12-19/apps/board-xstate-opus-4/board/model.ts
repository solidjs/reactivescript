import type { Card, Column, Item } from "../api";

export type { Column };
export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

/** A card as the board holds it. `id` is null while the server has not yet answered its add. */
export type BoardCard = { key: string; id: number | null; title: string; done: number; total: number };
/** A checklist item. `id` is null while the server has not yet answered its add. */
export type BoardItem = { key: string; id: number | null; text: string; done: boolean };

export type BoardData = {
  /** null: the column has not loaded (yet) */
  cols: Record<Column, BoardCard[] | null>;
  /** the checklists loaded so far, by card id */
  checklists: Record<number, BoardItem[]>;
};

type OpBase = { opId: number; accepted: boolean };
/**
 * A write the user made. Writes show at once: the screen is the server's last answers (`BoardData`) with every
 * write not yet folded in replayed on top, in the order they were made. A declined write is dropped from the list
 * (so only its own effect goes back); accepted writes are folded into the data once every earlier write has settled.
 */
export type Op =
  | (OpBase & { kind: "move"; id: number; to: Column; index: number })
  | (OpBase & { kind: "add"; title: string; result?: { id: number; title: string } })
  | (OpBase & { kind: "archive"; id: number })
  | (OpBase & { kind: "rename"; id: number; title: string; result?: string })
  | (OpBase & { kind: "toggle"; cardId: number; itemId: number; done: boolean; result?: boolean })
  | (OpBase & { kind: "addItem"; cardId: number; text: string; result?: Item });

export type OpResult =
  | { kind: "move" }
  | { kind: "add"; card: { id: number; title: string } }
  | { kind: "archive" }
  | { kind: "rename"; title: string }
  | { kind: "toggle"; done: boolean }
  | { kind: "addItem"; item: Item };

export const emptyBoard: BoardData = { cols: { todo: null, doing: null, done: null }, checklists: {} };

export const toBoardCard = (c: Card): BoardCard => ({ key: `c${c.id}`, id: c.id, title: c.title, done: c.done, total: c.total });
export const toBoardItem = (i: Item): BoardItem => ({ key: `i${i.id}`, id: i.id, text: i.text, done: i.done });

export function findCard(board: BoardData, id: number): { col: Column; index: number; card: BoardCard } | null {
  for (const col of COLUMNS) {
    const list = board.cols[col];
    if (!list) continue;
    const index = list.findIndex(c => c.id === id);
    if (index >= 0) return { col, index, card: list[index] };
  }
  return null;
}

function updateCard(board: BoardData, id: number, f: (c: BoardCard) => BoardCard): BoardData {
  const at = findCard(board, id);
  if (!at) return board;
  const list = [...(board.cols[at.col] ?? [])];
  list[at.index] = f(at.card);
  return { ...board, cols: { ...board.cols, [at.col]: list } };
}

function removeCard(board: BoardData, id: number): { board: BoardData; card: BoardCard } | null {
  const at = findCard(board, id);
  if (!at) return null;
  const list = (board.cols[at.col] ?? []).filter((_, i) => i !== at.index);
  return { board: { ...board, cols: { ...board.cols, [at.col]: list } }, card: at.card };
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

export function applyOp(board: BoardData, op: Op): BoardData {
  switch (op.kind) {
    case "move": {
      if (!board.cols[op.to]) return board;
      const removed = removeCard(board, op.id);
      if (!removed) return board;
      const target = [...(removed.board.cols[op.to] ?? [])];
      target.splice(clamp(op.index, 0, target.length), 0, removed.card);
      return { ...removed.board, cols: { ...removed.board.cols, [op.to]: target } };
    }
    case "add": {
      const todo = board.cols.todo;
      if (!todo) return board;
      const card: BoardCard = op.result
        ? { key: `add${op.opId}`, id: op.result.id, title: op.result.title, done: 0, total: 0 }
        : { key: `add${op.opId}`, id: null, title: op.title, done: 0, total: 0 };
      return { ...board, cols: { ...board.cols, todo: [...todo, card] } };
    }
    case "archive":
      return removeCard(board, op.id)?.board ?? board;
    case "rename": {
      const title = op.result ?? op.title;
      return updateCard(board, op.id, c => ({ ...c, title }));
    }
    case "toggle": {
      const list = board.checklists[op.cardId];
      if (!list) return board;
      const done = op.result ?? op.done;
      return { ...board, checklists: { ...board.checklists, [op.cardId]: list.map(i => (i.id === op.itemId ? { ...i, done } : i)) } };
    }
    case "addItem": {
      const list = board.checklists[op.cardId];
      if (!list) return board;
      const item: BoardItem = op.result
        ? { key: `add${op.opId}`, id: op.result.id, text: op.result.text, done: op.result.done }
        : { key: `add${op.opId}`, id: null, text: op.text, done: false };
      return { ...board, checklists: { ...board.checklists, [op.cardId]: [...list, item] } };
    }
  }
}

/** A card whose checklist is loaded counts its items from that checklist, so the two always agree. */
function syncCounts(board: BoardData): BoardData {
  const cols = { ...board.cols };
  for (const col of COLUMNS) {
    const list = cols[col];
    if (!list) continue;
    cols[col] = list.map(c => {
      const items = c.id === null ? undefined : board.checklists[c.id];
      if (!items) return c;
      const done = items.filter(i => i.done).length;
      return done === c.done && items.length === c.total ? c : { ...c, done, total: items.length };
    });
  }
  return { ...board, cols };
}

/** What the screen shows: the server's answers with the writes not yet folded in on top. */
export function display(board: BoardData, ops: readonly Op[]): BoardData {
  return syncCounts(ops.reduce(applyOp, board));
}

/** Folds the accepted writes at the head of the list into the data. */
export function fold(board: BoardData, ops: readonly Op[]): { board: BoardData; ops: Op[] } {
  let i = 0;
  let next = board;
  while (i < ops.length && ops[i].accepted) next = applyOp(next, ops[i++]);
  return { board: next, ops: ops.slice(i) };
}

export function withResult(op: Op, result: OpResult): Op {
  if (op.kind === "add" && result.kind === "add") return { ...op, accepted: true, result: result.card };
  if (op.kind === "rename" && result.kind === "rename") return { ...op, accepted: true, result: result.title };
  if (op.kind === "toggle" && result.kind === "toggle") return { ...op, accepted: true, result: result.done };
  if (op.kind === "addItem" && result.kind === "addItem") return { ...op, accepted: true, result: result.item };
  return { ...op, accepted: true };
}

/** Doing's card count as shown, moves not yet answered included; null while it has not loaded. */
export const doingCount = (shown: BoardData) => shown.cols.doing?.length ?? null;
