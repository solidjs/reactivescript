import type { Card, Column, Item } from "./api";
import { applyOp, type Answer, type Op, type View } from "./model";

export type CardError = { cardId: number; message: string } | null;

export type BoardState = {
  /** the board as the server last said, with accepted writes applied */
  base: View;
  /** writes the server has not answered yet, oldest first */
  ops: Op[];
  /** bumped whenever a write starts, so that reloads asked before it are dropped */
  epoch: number;
  selected: number | null;
  moveError: string | null;
  addError: string | null;
  archiveError: string | null;
  renameError: CardError;
  itemError: CardError;
};

export type BoardAction =
  | { type: "colLoading"; column: Column; seq: number }
  | { type: "colLoaded"; column: Column; seq: number; cards: Card[] }
  | { type: "colFailed"; column: Column; seq: number; message: string }
  | { type: "colRefreshed"; column: Column; epoch: number; cards: Card[] }
  | { type: "select"; id: number; seq: number }
  | { type: "checklistLoaded"; cardId: number; seq: number; items: Item[] }
  | { type: "checklistFailed"; cardId: number; seq: number; message: string }
  | { type: "checklistRefreshed"; cardId: number; seq: number; epoch: number; items: Item[] }
  | { type: "start"; op: Op }
  | { type: "accepted"; key: number; answer?: Answer }
  | { type: "declined"; key: number; message: string };

export function initBoard(): BoardState {
  return {
    base: {
      cols: { todo: { status: "loading", seq: 0 }, doing: { status: "loading", seq: 0 }, done: { status: "loading", seq: 0 } },
      checklist: null,
    },
    ops: [],
    epoch: 0,
    selected: null,
    moveError: null,
    addError: null,
    archiveError: null,
    renameError: null,
    itemError: null,
  };
}

const withCol = (s: BoardState, column: Column, col: View["cols"][Column]): BoardState => ({
  ...s,
  base: { ...s.base, cols: { ...s.base.cols, [column]: col } },
});

function settle(s: BoardState, key: number): BoardState {
  const ops = s.ops.filter(o => o.key !== key);
  return { ...s, ops, };
}

export function boardReducer(s: BoardState, a: BoardAction): BoardState {
  switch (a.type) {
    case "colLoading":
      return withCol(s, a.column, { status: "loading", seq: a.seq });
    case "colLoaded": {
      const c = s.base.cols[a.column];
      if (c.status !== "loading" || c.seq !== a.seq) return s;
      return withCol(s, a.column, { status: "ok", seq: a.seq, cards: a.cards });
    }
    case "colFailed": {
      const c = s.base.cols[a.column];
      if (c.status !== "loading" || c.seq !== a.seq) return s;
      return withCol(s, a.column, { status: "error", seq: a.seq, message: a.message });
    }
    case "colRefreshed": {
      const c = s.base.cols[a.column];
      if (c.status !== "ok" || a.epoch !== s.epoch || s.ops.length) return s;
      return withCol(s, a.column, { ...c, cards: a.cards });
    }
    case "select":
      if (s.selected === a.id) return s;
      return {
        ...s,
        selected: a.id,
        renameError: null,
        itemError: null,
        base: { ...s.base, checklist: { cardId: a.id, seq: a.seq, status: "loading" } },
      };
    case "checklistLoaded":
    case "checklistFailed": {
      const c = s.base.checklist;
      if (!c || c.status !== "loading" || c.cardId !== a.cardId || c.seq !== a.seq) return s;
      const checklist = a.type === "checklistLoaded"
        ? { cardId: a.cardId, seq: a.seq, status: "ok" as const, items: a.items }
        : { cardId: a.cardId, seq: a.seq, status: "error" as const, message: a.message };
      return { ...s, base: { ...s.base, checklist } };
    }
    case "checklistRefreshed": {
      const c = s.base.checklist;
      if (!c || c.status !== "ok" || c.cardId !== a.cardId || c.seq !== a.seq || a.epoch !== s.epoch || s.ops.length) return s;
      return { ...s, base: { ...s.base, checklist: { ...c, items: a.items } } };
    }
    case "start": {
      const op = a.op;
      let next: BoardState = { ...s, ops: [...s.ops, op], epoch: s.epoch + 1 };
      switch (op.kind) {
        case "move": next = { ...next, moveError: null }; break;
        case "add": next = { ...next, addError: null }; break;
        case "rename": next = { ...next, renameError: null }; break;
        case "toggle":
        case "addItem": next = { ...next, itemError: null }; break;
        case "archive":
          next = { ...next, archiveError: null };
          if (next.selected === op.id) {
            next = { ...next, selected: null, renameError: null, itemError: null, base: { ...next.base, checklist: null } };
          }
          break;
      }
      return next;
    }
    case "accepted": {
      const op = s.ops.find(o => o.key === a.key);
      if (!op) return s;
      return settle({ ...s, base: applyOp(s.base, op, a.answer ?? {}) }, a.key);
    }
    case "declined": {
      const op = s.ops.find(o => o.key === a.key);
      if (!op) return s;
      const next = settle(s, a.key);
      const message = a.message;
      switch (op.kind) {
        case "move": return { ...next, moveError: message };
        case "add": return { ...next, addError: message };
        case "archive": return { ...next, archiveError: message };
        case "rename": return { ...next, renameError: { cardId: op.id, message } };
        case "toggle":
        case "addItem": return { ...next, itemError: { cardId: op.cardId, message } };
      }
    }
  }
}

/** the board as shown: the server's board with the unanswered writes on top */
export const shown = (s: BoardState): View => s.ops.reduce((v, op) => applyOp(v, op), s.base);
