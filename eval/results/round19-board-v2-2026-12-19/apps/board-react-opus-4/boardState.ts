import type { Card, Column, Item } from "./api.js";
import { COLUMNS, applyOp, settleOps, toVCard, toVItem } from "./model";
import type { Cols, List, Op, VCard, VItem, View } from "./model";

export type ColState = { status: "loading" | "error" | "ok"; error: string; cards: VCard[]; req: number };
export type ListState = { cardId: number; status: "loading" | "error" | "ok"; error: string; items: VItem[]; req: number } | null;
export type CardError = { cardId: number; message: string } | null;

export type BoardState = {
  cols: Record<Column, ColState>;
  list: ListState;
  ops: Op[];
  selected: number | null;
  moveError: string | null;
  addError: string | null;
  archiveError: string | null;
  renameError: CardError;
  itemError: CardError;
};

export type ErrorField = "moveError" | "addError" | "archiveError" | "renameError" | "itemError";

export type Action =
  | { type: "colStart"; col: Column; req: number; background: boolean }
  | { type: "colLoaded"; col: Column; req: number; cards: Card[] }
  | { type: "colFailed"; col: Column; req: number; error: string }
  | { type: "select"; id: number; req: number }
  | { type: "listStart"; cardId: number; req: number }
  | { type: "listLoaded"; req: number; items: Item[] }
  | { type: "listFailed"; req: number; error: string }
  | { type: "write"; op: Op; clear: ErrorField; deselect?: boolean }
  | { type: "settle"; seq: number; ok: boolean; patch?: Partial<Op>; error?: { field: ErrorField; message: string; cardId?: number } };

export function initialBoard(): BoardState {
  const col = (): ColState => ({ status: "loading", error: "", cards: [], req: 0 });
  return {
    cols: { todo: col(), doing: col(), done: col() },
    list: null,
    ops: [],
    selected: null,
    moveError: null,
    addError: null,
    archiveError: null,
    renameError: null,
    itemError: null,
  };
}

function baseView(s: BoardState): View {
  const cols = {} as Cols;
  for (const c of COLUMNS) cols[c] = s.cols[c].cards;
  const list: List = s.list && s.list.status === "ok" ? { cardId: s.list.cardId, items: s.list.items } : null;
  return { cols, list };
}

/** What the board shows: the server's data with every write that has not been declined applied on top, in order. */
export function boardView(s: BoardState): View {
  return s.ops.reduce(applyOp, baseView(s));
}

export function boardReducer(s: BoardState, a: Action): BoardState {
  switch (a.type) {
    case "colStart": {
      const c = s.cols[a.col];
      const next: ColState = a.background && c.status === "ok" ? { ...c, req: a.req } : { ...c, status: "loading", error: "", req: a.req };
      return { ...s, cols: { ...s.cols, [a.col]: next } };
    }
    case "colLoaded": {
      const c = s.cols[a.col];
      if (c.req !== a.req) return s;
      return { ...s, cols: { ...s.cols, [a.col]: { ...c, status: "ok", error: "", cards: a.cards.map(toVCard) } } };
    }
    case "colFailed": {
      const c = s.cols[a.col];
      if (c.req !== a.req) return s;
      // A background refresh that fails keeps what is shown.
      if (c.status === "ok") return s;
      return { ...s, cols: { ...s.cols, [a.col]: { ...c, status: "error", error: a.error } } };
    }
    case "select":
      return {
        ...s,
        selected: a.id,
        list: { cardId: a.id, status: "loading", error: "", items: [], req: a.req },
        renameError: null,
        itemError: null,
      };
    case "listStart":
      if (!s.list || s.list.cardId !== a.cardId) return s;
      return { ...s, list: { ...s.list, req: a.req } };
    case "listLoaded":
      if (!s.list || s.list.req !== a.req) return s;
      return { ...s, list: { ...s.list, status: "ok", error: "", items: a.items.map(toVItem) } };
    case "listFailed":
      if (!s.list || s.list.req !== a.req) return s;
      if (s.list.status === "ok") return s;
      return { ...s, list: { ...s.list, status: "error", error: a.error } };
    case "write":
      return {
        ...s,
        ops: [...s.ops, a.op],
        [a.clear]: null,
        ...(a.deselect ? { selected: null, list: null, renameError: null, itemError: null } : {}),
      };
    case "settle": {
      if (!s.ops.some(o => o.seq === a.seq)) return s;
      const { ops, base } = settleOps(s.ops, baseView(s), a.seq, a.ok, a.patch ?? {}, applyOp);
      const cols = { ...s.cols };
      for (const c of COLUMNS) cols[c] = { ...s.cols[c], cards: base.cols[c] };
      const list = s.list && base.list && s.list.cardId === base.list.cardId ? { ...s.list, items: base.list.items } : s.list;
      let next: BoardState = { ...s, ops, cols, list };
      if (a.error) {
        const e = a.error;
        if (e.field === "renameError" || e.field === "itemError") next = { ...next, [e.field]: { cardId: e.cardId ?? -1, message: e.message } };
        else next = { ...next, [e.field]: e.message };
      }
      return next;
    }
  }
}
