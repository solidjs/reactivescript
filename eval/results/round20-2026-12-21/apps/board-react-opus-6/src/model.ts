// Pure state model of the board: server snapshots ("bases") plus an ordered list of the user's
// writes ("ops") laid over them. A pending op is always shown; an accepted op is shown until a
// fetch asked after its acceptance has landed (that fetch already contains it).
import type { Card, Column, Item } from "./api";

export const COLUMNS: Column[] = ["todo", "doing", "done"];
export const COLUMN_NAME: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

export type ViewCard = Card & { adding: boolean };
export type ViewItem = Item & { adding: boolean };

type OpBody =
  | { kind: "move"; id: number; from: Column; col: Column; index: number }
  | { kind: "rename"; id: number; title: string }
  | { kind: "archive"; id: number }
  | { kind: "add"; tempId: number; title: string; realId: number | null }
  | { kind: "toggle"; cardId: number; itemId: number; done: boolean; prev: boolean }
  | { kind: "addItem"; cardId: number; tempId: number; text: string; realId: number | null };
export type Op = OpBody & { key: number; confirmedSeq: number | null };
export type OpKind = Op["kind"];

export type Load<T> = { status: "loading" | "error" | "ok"; data: T; error: string; landed: number; reqSeq: number };
export type ChecklistState = Load<Item[]> & { cardId: number };
export type CardError = { cardId: number; message: string } | null;

export type BoardState = {
  cols: Record<Column, Load<Card[]>>;
  ops: Op[];
  selected: number | null;
  checklist: ChecklistState | null;
  moveError: string | null;
  addError: string | null;
  archiveError: string | null;
  renameError: CardError;
  itemError: CardError;
};

const loading = <T,>(data: T, reqSeq = 0): Load<T> => ({ status: "loading", data, error: "", landed: 0, reqSeq });

export const initialBoard = (): BoardState => ({
  cols: { todo: loading([]), doing: loading([]), done: loading([]) },
  ops: [],
  selected: null,
  checklist: null,
  moveError: null,
  addError: null,
  archiveError: null,
  renameError: null,
  itemError: null,
});

export type BoardAction =
  | { type: "colRequest"; col: Column; seq: number; background: boolean }
  | { type: "colLoaded"; col: Column; seq: number; cards: Card[] }
  | { type: "colFailed"; col: Column; seq: number; message: string }
  | { type: "select"; cardId: number; seq: number }
  | { type: "checklistRequest"; cardId: number; seq: number; background: boolean }
  | { type: "checklistLoaded"; cardId: number; seq: number; items: Item[] }
  | { type: "checklistFailed"; cardId: number; seq: number; message: string }
  | { type: "begin"; op: Op }
  | { type: "confirm"; key: number; seq: number; realId?: number }
  | { type: "decline"; key: number; message: string };

const minLanded = (s: BoardState) => Math.min(...COLUMNS.map(c => s.cols[c].landed));
const isChecklistOp = (op: Op): op is Op & { kind: "toggle" | "addItem" } => op.kind === "toggle" || op.kind === "addItem";

/** whether an op still has to be laid over the board's bases */
const onBoard = (op: Op, landed: number) => op.confirmedSeq === null || landed < op.confirmedSeq;
/** whether an op still has to be laid over a checklist's base */
const onChecklist = (op: Op, cl: ChecklistState | null) =>
  isChecklistOp(op) && cl !== null && cl.cardId === op.cardId && (op.confirmedSeq === null || cl.landed < op.confirmedSeq);

/** drop accepted ops that every snapshot on hand already contains */
function collect(s: BoardState): BoardState {
  const landed = minLanded(s);
  const ops = s.ops.filter(op => onBoard(op, landed) || onChecklist(op, s.checklist));
  return ops.length === s.ops.length ? s : { ...s, ops };
}

export function boardReducer(s: BoardState, a: BoardAction): BoardState {
  switch (a.type) {
    case "colRequest": {
      const c = s.cols[a.col];
      const next: Load<Card[]> = a.background && c.status === "ok" ? { ...c, reqSeq: a.seq } : { ...c, status: "loading", data: [], error: "", reqSeq: a.seq };
      return { ...s, cols: { ...s.cols, [a.col]: next } };
    }
    case "colLoaded": {
      const c = s.cols[a.col];
      if (a.seq < c.landed) return s;
      return collect({ ...s, cols: { ...s.cols, [a.col]: { ...c, status: "ok", data: a.cards, error: "", landed: a.seq } } });
    }
    case "colFailed": {
      const c = s.cols[a.col];
      // a failed background re-ask keeps what is on screen
      if (c.status === "ok" || a.seq < c.reqSeq) return s;
      return { ...s, cols: { ...s.cols, [a.col]: { ...c, status: "error", data: [], error: a.message } } };
    }
    case "select":
      if (s.selected === a.cardId) return s;
      return {
        ...s,
        selected: a.cardId,
        checklist: { ...loading<Item[]>([], a.seq), cardId: a.cardId },
        renameError: null,
        itemError: null,
      };
    case "checklistRequest": {
      const cl = s.checklist;
      if (!cl || cl.cardId !== a.cardId) return s;
      const next: ChecklistState = a.background && cl.status === "ok" ? { ...cl, reqSeq: a.seq } : { ...cl, status: "loading", data: [], error: "", reqSeq: a.seq };
      return { ...s, checklist: next };
    }
    case "checklistLoaded": {
      const cl = s.checklist;
      if (!cl || cl.cardId !== a.cardId || a.seq < cl.landed) return s;
      return collect({ ...s, checklist: { ...cl, status: "ok", data: a.items, error: "", landed: a.seq } });
    }
    case "checklistFailed": {
      const cl = s.checklist;
      if (!cl || cl.cardId !== a.cardId || cl.status === "ok" || a.seq < cl.reqSeq) return s;
      return { ...s, checklist: { ...cl, status: "error", data: [], error: a.message } };
    }
    case "begin": {
      const op = a.op;
      const next: BoardState = { ...s, ops: [...s.ops, op] };
      switch (op.kind) {
        case "move": next.moveError = null; break;
        case "add": next.addError = null; break;
        case "rename": next.renameError = null; break;
        case "archive":
          next.archiveError = null;
          if (s.selected === op.id) { next.selected = null; next.checklist = null; next.renameError = null; next.itemError = null; }
          break;
        case "toggle": case "addItem": next.itemError = null; break;
      }
      return next;
    }
    case "confirm":
      return collect({
        ...s,
        ops: s.ops.map(op => {
          if (op.key !== a.key) return op;
          if ((op.kind === "add" || op.kind === "addItem") && a.realId !== undefined) return { ...op, realId: a.realId, confirmedSeq: a.seq };
          return { ...op, confirmedSeq: a.seq };
        }),
      });
    case "decline": {
      const i = s.ops.findIndex(op => op.key === a.key);
      if (i < 0) return s;
      const op = s.ops[i];
      let ops = s.ops.filter((_, j) => j !== i);
      if (op.kind === "toggle") {
        // the next toggle of the same item now starts from where this one started
        const j = ops.findIndex((o, k) => k >= i && o.kind === "toggle" && o.cardId === op.cardId && o.itemId === op.itemId);
        if (j >= 0) ops = ops.map((o, k) => (k === j && o.kind === "toggle" ? { ...o, prev: op.prev } : o));
      }
      const next: BoardState = { ...s, ops };
      const msg = a.message;
      switch (op.kind) {
        case "move": next.moveError = `move error: ${msg}`; break;
        case "add": next.addError = `add error: ${msg}`; break;
        case "archive": next.archiveError = `archive error: ${msg}`; break;
        case "rename": next.renameError = { cardId: op.id, message: `rename error: ${msg}` }; break;
        case "toggle": case "addItem": next.itemError = { cardId: op.cardId, message: `item error: ${msg}` }; break;
      }
      return next;
    }
  }
}

export type BoardView = Record<Column, ViewCard[]>;

/** the board as shown: bases with the ops laid over them */
export function viewBoard(s: BoardState): BoardView {
  const view = {} as BoardView;
  for (const c of COLUMNS) view[c] = s.cols[c].status === "ok" ? s.cols[c].data.map(card => ({ ...card, adding: false })) : [];
  /** an accepted op that a snapshot of `col` asked after its acceptance already contains */
  const fresh = (op: Op, col: Column) => op.confirmedSeq !== null && s.cols[col].landed > op.confirmedSeq;
  const find = (id: number): [Column, number] | null => {
    for (const c of COLUMNS) {
      const i = view[c].findIndex(card => card.id === id && !card.adding);
      if (i >= 0) return [c, i];
    }
    return null;
  };
  /** change card `id` where it is shown, unless that column's snapshot already has the op */
  const edit = (op: Op, id: number, f: (card: ViewCard) => ViewCard | null) => {
    const at = find(id);
    if (!at || fresh(op, at[0])) return;
    const next = f(view[at[0]][at[1]]);
    if (next) view[at[0]][at[1]] = next;
    else view[at[0]].splice(at[1], 1);
  };
  for (const op of s.ops) {
    switch (op.kind) {
      case "move": {
        if (fresh(op, op.from) && fresh(op, op.col)) break;
        if (s.cols[op.col].status !== "ok") break;
        const at = find(op.id);
        if (!at) break;
        const [card] = view[at[0]].splice(at[1], 1);
        const list = view[op.col];
        list.splice(Math.max(0, Math.min(op.index, list.length)), 0, card);
        break;
      }
      case "rename": edit(op, op.id, card => ({ ...card, title: op.title })); break;
      case "archive": edit(op, op.id, () => null); break;
      case "add":
        if (s.cols.todo.status !== "ok" || fresh(op, "todo")) break;
        if (op.realId !== null && find(op.realId)) break;
        view.todo.push({ id: op.realId ?? op.tempId, title: op.title, done: 0, total: 0, adding: op.realId === null });
        break;
      case "toggle": {
        const delta = Number(op.done) - Number(op.prev);
        edit(op, op.cardId, card => ({ ...card, done: Math.max(0, Math.min(card.total, card.done + delta)) }));
        break;
      }
      case "addItem": edit(op, op.cardId, card => ({ ...card, total: card.total + 1 })); break;
    }
  }
  return view;
}

/** the selected card's checklist as shown */
export function viewChecklist(s: BoardState): ViewItem[] {
  const cl = s.checklist;
  if (!cl || cl.status !== "ok") return [];
  const items: ViewItem[] = cl.data.map(item => ({ ...item, adding: false }));
  for (const op of s.ops) {
    if (!onChecklist(op, cl)) continue;
    if (op.kind === "toggle") {
      const i = items.findIndex(item => item.id === op.itemId && !item.adding);
      if (i >= 0) items[i] = { ...items[i], done: op.done };
    } else if (op.kind === "addItem") {
      if (op.realId !== null && items.some(item => item.id === op.realId && !item.adding)) continue;
      items.push({ id: op.realId ?? op.tempId, text: op.text, done: false, adding: op.realId === null });
    }
  }
  return items;
}

export function locate(view: BoardView, id: number): { col: Column; index: number; card: ViewCard } | null {
  for (const col of COLUMNS) {
    const index = view[col].findIndex(c => c.id === id && !c.adding);
    if (index >= 0) return { col, index, card: view[col][index] };
  }
  return null;
}
