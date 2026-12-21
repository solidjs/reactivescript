import { enqueueActions, setup } from "xstate";
import * as api from "./api.js";
import type { Card, Column, Item } from "./api.js";
import { createRequestMachine, messageOf } from "./request";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
/** Doing holds at most this many cards (the server enforces it too). */
export const WIP_LIMIT = 3;

export type Dir = "left" | "right" | "up" | "down";

// ---------------------------------------------------------------------------------------------------------------
// State kept by the machine.
//
// The board is shared with other people, and several of our own writes can be in the air at once. So the machine
// keeps what the server last told it (the "base") apart from the writes it has sent but not heard back about
// ("ops"). What the page shows is always the base with the pending ops replayed on top (see `boardView`). An
// accepted write is folded into the base; a declined one is simply dropped, which takes back exactly that write and
// nothing else. After a write settles, the columns (or checklist) it touched are asked again, once none of our other
// writes there are still out, so the page catches up with what other people did.
// ---------------------------------------------------------------------------------------------------------------

type ColumnState = {
  status: "loading" | "error" | "ready";
  cards: Card[];
  error: string;
  /** the latest fetch asked; answers to older ones are dropped */
  seq: number;
  /** bumped whenever one of our writes touching this column is accepted */
  epoch: number;
  /** wants asking again once no write of ours touching it is out */
  dirty: boolean;
};

type ChecklistState = {
  cardId: number;
  status: "loading" | "error" | "ready";
  items: Item[];
  error: string;
  seq: number;
  dirty: boolean;
};

type OpBase = { opId: number; cols: Column[] };
export type MoveOp = OpBase & { kind: "move"; id: number; to: Column; index: number };
export type AddCardOp = OpBase & { kind: "addCard"; title: string };
export type ArchiveOp = OpBase & { kind: "archive"; id: number };
export type RenameOp = OpBase & { kind: "rename"; id: number; title: string };
export type ToggleOp = OpBase & { kind: "toggle"; cardId: number; itemId: number; done: boolean };
export type AddItemOp = OpBase & { kind: "addItem"; cardId: number; text: string };
export type Op = MoveOp | AddCardOp | ArchiveOp | RenameOp | ToggleOp | AddItemOp;

type Accepted =
  | { kind: "move"; op: MoveOp; output: { id: number; column: string; index: number } }
  | { kind: "addCard"; op: AddCardOp; output: { id: number; title: string } }
  | { kind: "archive"; op: ArchiveOp }
  | { kind: "rename"; op: RenameOp; output: { id: number; title: string } }
  | { kind: "toggle"; op: ToggleOp; output: { id: number; done: boolean } }
  | { kind: "addItem"; op: AddItemOp; output: Item };

export type BoardContext = {
  cols: Record<Column, ColumnState>;
  ops: Op[];
  /** counter for request sequence numbers and op ids */
  counter: number;
  selected: number | null;
  checklist: ChecklistState | null;
  /** the server's last word on each checklist item's done flag, by `cardId:itemId` */
  itemBase: Record<string, boolean>;
  /** bumped whenever one of our item writes on that card is accepted */
  itemEpoch: Record<number, number>;
  moveError: string | null;
  addError: string | null;
  archiveError: string | null;
  renameError: string | null;
  itemError: string | null;
};

// ---------------------------------------------------------------------------------------------------------------
// Requests and the events they answer with.
// ---------------------------------------------------------------------------------------------------------------

type Req =
  | { kind: "cards"; col: Column; seq: number; epoch: number }
  | { kind: "checklist"; cardId: number; seq: number; epoch: number }
  | { kind: "write"; op: Op };

type ServerEvent =
  | { type: "cards.loaded"; col: Column; seq: number; epoch: number; cards: Card[] }
  | { type: "cards.failed"; col: Column; seq: number; epoch: number; message: string }
  | { type: "checklist.loaded"; cardId: number; seq: number; epoch: number; items: Item[] }
  | { type: "checklist.failed"; cardId: number; seq: number; epoch: number; message: string }
  | { type: "write.accepted"; result: Accepted }
  | { type: "write.declined"; op: Op; message: string };

export type BoardEvent =
  | { type: "retry"; col: Column }
  | { type: "move"; id: number; dir: Dir }
  | { type: "addCard"; title: string }
  | { type: "select"; id: number }
  | { type: "rename"; title: string }
  | { type: "archive" }
  | { type: "toggle"; itemId: number }
  | { type: "addItem"; text: string }
  | ServerEvent;

async function write(op: Op): Promise<Accepted> {
  switch (op.kind) {
    case "move":
      return { kind: "move", op, output: await api.moveCard(op.id, op.to, op.index) };
    case "addCard":
      return { kind: "addCard", op, output: await api.addCard("todo", op.title) };
    case "archive":
      await api.archiveCard(op.id);
      return { kind: "archive", op };
    case "rename":
      return { kind: "rename", op, output: await api.renameCard(op.id, op.title) };
    case "toggle":
      return { kind: "toggle", op, output: await api.toggleItem(op.cardId, op.itemId, op.done) };
    case "addItem":
      return { kind: "addItem", op, output: await api.addItem(op.cardId, op.text) };
  }
}

async function perform(req: Req): Promise<ServerEvent> {
  switch (req.kind) {
    case "cards":
      try {
        const cards = await api.fetchCards(req.col);
        return { type: "cards.loaded", col: req.col, seq: req.seq, epoch: req.epoch, cards };
      } catch (e) {
        return { type: "cards.failed", col: req.col, seq: req.seq, epoch: req.epoch, message: messageOf(e) };
      }
    case "checklist":
      try {
        const items = await api.fetchChecklist(req.cardId);
        return { type: "checklist.loaded", cardId: req.cardId, seq: req.seq, epoch: req.epoch, items };
      } catch (e) {
        return { type: "checklist.failed", cardId: req.cardId, seq: req.seq, epoch: req.epoch, message: messageOf(e) };
      }
    case "write":
      try {
        return { type: "write.accepted", result: await write(req.op) };
      } catch (e) {
        return { type: "write.declined", op: req.op, message: messageOf(e) };
      }
  }
}

const requestMachine = createRequestMachine<Req>(perform);

// ---------------------------------------------------------------------------------------------------------------
// What the page shows: the base with the pending ops replayed on top.
// ---------------------------------------------------------------------------------------------------------------

export type ViewCard = { key: string; id: number | null; title: string; done: number; total: number };
export type ViewColumn = { status: ColumnState["status"]; error: string; cards: ViewCard[] };
export type BoardView = Record<Column, ViewColumn>;
export type ViewItem = { key: string; id: number | null; text: string; done: boolean };
export type ChecklistView = { status: ChecklistState["status"]; error: string; items: ViewItem[] };

const itemKey = (cardId: number, itemId: number) => `${cardId}:${itemId}`;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const isColumn = (c: string): c is Column => (COLUMNS as readonly string[]).includes(c);

function findIn<T extends { id: number | null }>(lists: Record<Column, T[]>, id: number): T | undefined {
  for (const col of COLUMNS) {
    const found = lists[col].find(c => c.id === id);
    if (found) return found;
  }
  return undefined;
}

function takeFrom<T extends { id: number | null }>(lists: Record<Column, T[]>, id: number): T | undefined {
  for (const col of COLUMNS) {
    const i = lists[col].findIndex(c => c.id === id);
    if (i >= 0) return lists[col].splice(i, 1)[0];
  }
  return undefined;
}

export function boardView(ctx: BoardContext): BoardView {
  const lists = {} as Record<Column, ViewCard[]>;
  for (const col of COLUMNS) {
    const s = ctx.cols[col];
    lists[col] = s.status === "ready" ? s.cards.map(c => ({ key: `card-${c.id}`, ...c })) : [];
  }
  const running: Record<string, boolean> = { ...ctx.itemBase };
  const adding: ViewCard[] = [];
  for (const op of ctx.ops) {
    switch (op.kind) {
      case "move": {
        if (ctx.cols[op.to].status !== "ready") break;
        const card = takeFrom(lists, op.id);
        if (!card) break;
        const list = lists[op.to];
        list.splice(clamp(op.index, 0, list.length), 0, card);
        break;
      }
      case "archive":
        takeFrom(lists, op.id);
        break;
      case "rename": {
        const card = findIn(lists, op.id);
        if (card) card.title = op.title;
        break;
      }
      case "toggle": {
        const k = itemKey(op.cardId, op.itemId);
        const before = running[k] ?? !op.done;
        running[k] = op.done;
        const card = findIn(lists, op.cardId);
        if (card) card.done = clamp(card.done + Number(op.done) - Number(before), 0, card.total);
        break;
      }
      case "addItem": {
        const card = findIn(lists, op.cardId);
        if (card) card.total += 1;
        break;
      }
      case "addCard":
        adding.push({ key: `adding-${op.opId}`, id: null, title: op.title, done: 0, total: 0 });
        break;
    }
  }
  if (ctx.cols.todo.status === "ready") lists.todo.push(...adding);
  const view = {} as BoardView;
  for (const col of COLUMNS) view[col] = { status: ctx.cols[col].status, error: ctx.cols[col].error, cards: lists[col] };
  return view;
}

export function checklistView(ctx: BoardContext): ChecklistView | null {
  const cl = ctx.checklist;
  if (!cl || cl.cardId !== ctx.selected) return null;
  if (cl.status !== "ready") return { status: cl.status, error: cl.error, items: [] };
  const items: ViewItem[] = cl.items.map(i => ({ key: `item-${i.id}`, id: i.id, text: i.text, done: i.done }));
  for (const op of ctx.ops) {
    if (op.kind === "toggle" && op.cardId === cl.cardId) {
      const item = items.find(i => i.id === op.itemId);
      if (item) item.done = op.done;
    } else if (op.kind === "addItem" && op.cardId === cl.cardId) {
      items.push({ key: `adding-${op.opId}`, id: null, text: op.text, done: false });
    }
  }
  return { status: "ready", error: "", items };
}

/** Where the card would go, or null when it has nowhere to go (or may not go there now). */
export function planMove(ctx: BoardContext, view: BoardView, id: number, dir: Dir): { to: Column; index: number } | null {
  const from = COLUMNS.find(c => view[c].cards.some(x => x.id === id));
  if (!from) return null;
  const confirmed = (c: Column) => view[c].cards.filter(x => x.id !== null);
  const list = confirmed(from);
  const i = list.findIndex(x => x.id === id);
  if (dir === "up") return i > 0 ? { to: from, index: i - 1 } : null;
  if (dir === "down") return i < list.length - 1 ? { to: from, index: i + 1 } : null;
  const to = COLUMNS[COLUMNS.indexOf(from) + (dir === "left" ? -1 : 1)];
  if (!to || ctx.cols[to].status !== "ready") return null;
  if (to === "doing" && view.doing.cards.length >= WIP_LIMIT) return null;
  return { to, index: confirmed(to).length };
}

/** The column a card is in on the server, as far as we know, and the one it is shown in. */
function columnsOf(ctx: BoardContext, view: BoardView, id: number): Column[] {
  const cols = new Set<Column>();
  for (const col of COLUMNS) {
    if (ctx.cols[col].status === "ready" && ctx.cols[col].cards.some(c => c.id === id)) cols.add(col);
    if (view[col].cards.some(c => c.id === id)) cols.add(col);
  }
  return [...cols];
}

export function selectedCard(ctx: BoardContext, view: BoardView): { card: ViewCard; col: Column } | null {
  if (ctx.selected === null) return null;
  for (const col of COLUMNS) {
    const card = view[col].cards.find(c => c.id === ctx.selected);
    if (card) return { card, col };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// Transitions on the data, as pure functions: each returns the next context and the requests to send.
// ---------------------------------------------------------------------------------------------------------------

type Step = { ctx: BoardContext; reqs: Req[] };
type NewOp = Op extends infer O ? (O extends Op ? Omit<O, "opId"> : never) : never;
const none = (ctx: BoardContext): Step => ({ ctx, reqs: [] });

function setCol(ctx: BoardContext, col: Column, patch: Partial<ColumnState>): BoardContext {
  return { ...ctx, cols: { ...ctx.cols, [col]: { ...ctx.cols[col], ...patch } } };
}

function sendWrite(ctx: BoardContext, op: NewOp, patch: Partial<BoardContext>): Step {
  const full = { ...op, opId: ctx.counter + 1 } as Op;
  return { ctx: { ...ctx, ...patch, counter: ctx.counter + 1, ops: [...ctx.ops, full] }, reqs: [{ kind: "write", op: full }] };
}

/** Ask again whatever wants asking and has none of our writes out. */
function flush({ ctx, reqs }: Step): Step {
  let next = ctx;
  const out = [...reqs];
  for (const col of COLUMNS) {
    const s = next.cols[col];
    if (!s.dirty || next.ops.some(o => o.cols.includes(col))) continue;
    const seq = next.counter + 1;
    next = setCol({ ...next, counter: seq }, col, { dirty: false, seq });
    out.push({ kind: "cards", col, seq, epoch: s.epoch });
  }
  const cl = next.checklist;
  if (cl && cl.dirty && !next.ops.some(o => (o.kind === "toggle" || o.kind === "addItem") && o.cardId === cl.cardId)) {
    const seq = next.counter + 1;
    next = { ...next, counter: seq, checklist: { ...cl, dirty: false, seq } };
    out.push({ kind: "checklist", cardId: cl.cardId, seq, epoch: next.itemEpoch[cl.cardId] ?? 0 });
  }
  return { ctx: next, reqs: out };
}

function select(ctx: BoardContext, id: number): Step {
  if (ctx.selected === id) return none(ctx);
  const seq = ctx.counter + 1;
  return {
    ctx: {
      ...ctx,
      counter: seq,
      selected: id,
      renameError: null,
      itemError: null,
      checklist: { cardId: id, status: "loading", items: [], error: "", seq, dirty: false },
    },
    reqs: [{ kind: "checklist", cardId: id, seq, epoch: ctx.itemEpoch[id] ?? 0 }],
  };
}

function applyAccepted(ctx: BoardContext, result: Accepted): BoardContext {
  const cols = {} as Record<Column, ColumnState>;
  for (const col of COLUMNS) cols[col] = { ...ctx.cols[col], cards: ctx.cols[col].cards.map(c => ({ ...c })) };
  const lists = {} as Record<Column, Card[]>;
  for (const col of COLUMNS) lists[col] = cols[col].cards;
  let { checklist, itemBase, itemEpoch } = ctx;

  switch (result.kind) {
    case "move": {
      const to = isColumn(result.output.column) ? result.output.column : result.op.to;
      const card = takeFrom(lists, result.op.id);
      if (card && cols[to].status === "ready") lists[to].splice(clamp(result.output.index, 0, lists[to].length), 0, card);
      break;
    }
    case "addCard":
      if (!findIn(lists, result.output.id)) lists.todo.push({ id: result.output.id, title: result.output.title, done: 0, total: 0 });
      break;
    case "archive":
      takeFrom(lists, result.op.id);
      break;
    case "rename": {
      const card = findIn(lists, result.op.id);
      if (card) card.title = result.output.title;
      break;
    }
    case "toggle": {
      const { cardId, itemId } = result.op;
      const k = itemKey(cardId, itemId);
      const before = itemBase[k] ?? !result.output.done;
      const card = findIn(lists, cardId);
      if (card) card.done = clamp(card.done + Number(result.output.done) - Number(before), 0, card.total);
      itemBase = { ...itemBase, [k]: result.output.done };
      itemEpoch = { ...itemEpoch, [cardId]: (itemEpoch[cardId] ?? 0) + 1 };
      if (checklist && checklist.cardId === cardId && checklist.status === "ready") {
        checklist = { ...checklist, items: checklist.items.map(i => (i.id === itemId ? { ...i, done: result.output.done } : i)) };
      }
      break;
    }
    case "addItem": {
      const { cardId } = result.op;
      const item = result.output;
      const card = findIn(lists, cardId);
      if (card) {
        card.total += 1;
        if (item.done) card.done += 1;
      }
      itemBase = { ...itemBase, [itemKey(cardId, item.id)]: item.done };
      itemEpoch = { ...itemEpoch, [cardId]: (itemEpoch[cardId] ?? 0) + 1 };
      if (checklist && checklist.cardId === cardId && checklist.status === "ready" && !checklist.items.some(i => i.id === item.id)) {
        checklist = { ...checklist, items: [...checklist.items, item] };
      }
      break;
    }
  }
  for (const col of result.op.cols) cols[col].epoch += 1;
  return { ...ctx, cols, checklist, itemBase, itemEpoch };
}

/** After a write settles: drop it from the pending ops and mark what it touched for asking again. */
function settle(ctx: BoardContext, op: Op): BoardContext {
  const cols = { ...ctx.cols };
  for (const col of op.cols) if (cols[col].status === "ready") cols[col] = { ...cols[col], dirty: true };
  let checklist = ctx.checklist;
  if ((op.kind === "toggle" || op.kind === "addItem") && checklist && checklist.cardId === op.cardId && checklist.status === "ready") {
    checklist = { ...checklist, dirty: true };
  }
  return { ...ctx, cols, checklist, ops: ctx.ops.filter(o => o.opId !== op.opId) };
}

function reduce(ctx: BoardContext, event: BoardEvent): Step {
  switch (event.type) {
    case "retry": {
      if (ctx.cols[event.col].status !== "error") return none(ctx);
      const seq = ctx.counter + 1;
      const next = setCol({ ...ctx, counter: seq }, event.col, { status: "loading", error: "", seq, dirty: false });
      return { ctx: next, reqs: [{ kind: "cards", col: event.col, seq, epoch: next.cols[event.col].epoch }] };
    }

    case "move": {
      const view = boardView(ctx);
      const plan = planMove(ctx, view, event.id, event.dir);
      if (!plan) return none(ctx);
      const cols = [...new Set([...columnsOf(ctx, view, event.id), plan.to])];
      return sendWrite(ctx, { kind: "move", id: event.id, to: plan.to, index: plan.index, cols }, { moveError: null });
    }

    case "addCard": {
      const title = event.title.trim();
      if (!title || ctx.cols.todo.status !== "ready") return none(ctx);
      return sendWrite(ctx, { kind: "addCard", title, cols: ["todo"] }, { addError: null });
    }

    case "select":
      return select(ctx, event.id);

    case "rename": {
      const title = event.title.trim();
      const view = boardView(ctx);
      const sel = selectedCard(ctx, view);
      if (!title || !sel || sel.card.id === null) return none(ctx);
      return sendWrite(ctx, { kind: "rename", id: sel.card.id, title, cols: columnsOf(ctx, view, sel.card.id) }, { renameError: null });
    }

    case "archive": {
      const view = boardView(ctx);
      const sel = selectedCard(ctx, view);
      if (!sel || sel.card.id === null) return none(ctx);
      return sendWrite(
        ctx,
        { kind: "archive", id: sel.card.id, cols: columnsOf(ctx, view, sel.card.id) },
        { archiveError: null, selected: null, checklist: null, renameError: null, itemError: null },
      );
    }

    case "toggle": {
      const cl = checklistView(ctx);
      const item = cl?.items.find(i => i.id === event.itemId);
      if (!cl || cl.status !== "ready" || !item || ctx.selected === null) return none(ctx);
      const cardId = ctx.selected;
      return sendWrite(
        ctx,
        { kind: "toggle", cardId, itemId: event.itemId, done: !item.done, cols: columnsOf(ctx, boardView(ctx), cardId) },
        { itemError: null },
      );
    }

    case "addItem": {
      const text = event.text.trim();
      const cl = checklistView(ctx);
      if (!text || !cl || cl.status !== "ready" || ctx.selected === null) return none(ctx);
      const cardId = ctx.selected;
      return sendWrite(ctx, { kind: "addItem", cardId, text, cols: columnsOf(ctx, boardView(ctx), cardId) }, { itemError: null });
    }

    case "cards.loaded": {
      const s = ctx.cols[event.col];
      if (event.seq !== s.seq) return none(ctx);
      // One of our writes there was accepted while this was out: it may predate that write, so ask again.
      if (event.epoch !== s.epoch) return none(setCol(ctx, event.col, { dirty: true }));
      return none(setCol(ctx, event.col, { status: "ready", cards: event.cards, error: "" }));
    }

    case "cards.failed": {
      const s = ctx.cols[event.col];
      if (event.seq !== s.seq) return none(ctx);
      if (event.epoch !== s.epoch) return none(setCol(ctx, event.col, { dirty: true }));
      // A background refresh that fails leaves the cards as they are.
      if (s.status === "ready") return none(ctx);
      return none(setCol(ctx, event.col, { status: "error", cards: [], error: event.message }));
    }

    case "checklist.loaded": {
      const cl = ctx.checklist;
      if (!cl || cl.cardId !== event.cardId || cl.seq !== event.seq) return none(ctx);
      if (event.epoch !== (ctx.itemEpoch[event.cardId] ?? 0)) return none({ ...ctx, checklist: { ...cl, dirty: true } });
      const itemBase = { ...ctx.itemBase };
      for (const item of event.items) itemBase[itemKey(event.cardId, item.id)] = item.done;
      return none({ ...ctx, itemBase, checklist: { ...cl, status: "ready", items: event.items, error: "" } });
    }

    case "checklist.failed": {
      const cl = ctx.checklist;
      if (!cl || cl.cardId !== event.cardId || cl.seq !== event.seq) return none(ctx);
      if (event.epoch !== (ctx.itemEpoch[event.cardId] ?? 0)) return none({ ...ctx, checklist: { ...cl, dirty: true } });
      if (cl.status === "ready") return none(ctx);
      return none({ ...ctx, checklist: { ...cl, status: "error", items: [], error: event.message } });
    }

    case "write.accepted":
      return none(settle(applyAccepted(ctx, event.result), event.result.op));

    case "write.declined": {
      const { op, message } = event;
      const next = settle(ctx, op);
      switch (op.kind) {
        case "move":
          return none({ ...next, moveError: message });
        case "addCard":
          return none({ ...next, addError: message });
        case "archive":
          return none({ ...next, archiveError: message });
        case "rename":
          return none(next.selected === op.id ? { ...next, renameError: message } : next);
        case "toggle":
        case "addItem":
          return none(next.selected === op.cardId ? { ...next, itemError: message } : next);
      }
    }
  }
}

function initialColumn(seq: number): ColumnState {
  return { status: "loading", cards: [], error: "", seq, epoch: 0, dirty: false };
}

export const boardMachine = setup({
  types: {
    context: {} as BoardContext,
    events: {} as BoardEvent,
  },
  actors: {
    request: requestMachine,
  },
  actions: {
    /** Run the event through the data transitions, then send the requests they call for. */
    step: enqueueActions(({ context, event, enqueue }) => {
      const { ctx, reqs } = flush(reduce(context, event));
      enqueue.assign(ctx);
      for (const req of reqs) enqueue.spawnChild("request", { input: req });
    }),
    loadColumns: enqueueActions(({ context, enqueue }) => {
      for (const col of COLUMNS) {
        enqueue.spawnChild("request", { input: { kind: "cards", col, seq: context.cols[col].seq, epoch: context.cols[col].epoch } });
      }
    }),
  },
}).createMachine({
  id: "board",
  context: {
    cols: { todo: initialColumn(1), doing: initialColumn(2), done: initialColumn(3) },
    ops: [],
    counter: 3,
    selected: null,
    checklist: null,
    itemBase: {},
    itemEpoch: {},
    moveError: null,
    addError: null,
    archiveError: null,
    renameError: null,
    itemError: null,
  },
  entry: "loadColumns",
  on: {
    retry: { actions: "step" },
    move: { actions: "step" },
    addCard: { actions: "step" },
    select: { actions: "step" },
    rename: { actions: "step" },
    archive: { actions: "step" },
    toggle: { actions: "step" },
    addItem: { actions: "step" },
    "cards.loaded": { actions: "step" },
    "cards.failed": { actions: "step" },
    "checklist.loaded": { actions: "step" },
    "checklist.failed": { actions: "step" },
    "write.accepted": { actions: "step" },
    "write.declined": { actions: "step" },
  },
});
