import { enqueueActions, fromCallback, setup, type ActorRefFrom, type EventObject } from "xstate";
import { addCard, addItem, archiveCard, moveCard, renameCard, toggleItem, type Card, type Column, type Item } from "../api.js";
import {
  COLUMNS, PENDING, WIP_LIMIT, deriveBoard, deriveChecklist, locate, messageOf, nextTicket,
  type BoardView, type Op, type Source,
} from "../model";
import { checklistMachine, type ChecklistRef } from "./checklist";
import { columnMachine, type ColumnRef } from "./column";

export type Direction = "left" | "right" | "up" | "down";

type WriteResult = { id?: number; item?: Item };
type WriteEvent =
  | { type: "write.ok"; opId: number; result: WriteResult }
  | { type: "write.fail"; opId: number; message: string };

async function perform(op: Op): Promise<WriteResult> {
  switch (op.kind) {
    case "move": await moveCard(op.id, op.to, op.index); return {};
    case "rename": await renameCard(op.id, op.title); return {};
    case "archive": await archiveCard(op.id); return {};
    case "addCard": return { id: (await addCard("todo", op.title)).id };
    case "toggle": await toggleItem(op.cardId, op.itemId, op.done); return {};
    case "addItem": return { item: await addItem(op.cardId, op.text) };
  }
}

/** One write to the server; it reports back to the board whether the server accepted or declined it. */
const writer = fromCallback<EventObject, Op>(({ input, sendBack }) => {
  let live = true;
  perform(input).then(
    result => { if (live) sendBack({ type: "write.ok", opId: input.opId, result } satisfies WriteEvent); },
    error => { if (live) sendBack({ type: "write.fail", opId: input.opId, message: messageOf(error) } satisfies WriteEvent); },
  );
  return () => { live = false; };
});

export type BoardContext = {
  cols: Record<Column, ColumnRef>;
  selectedId: number | null;
  checklist: ChecklistRef | null;
  /** writes in flight, and accepted writes that a fetch has not shown yet, oldest first */
  ops: Op[];
  nextOpId: number;
  moveError: string | null;
  addError: string | null;
  archiveError: string | null;
  renameError: string | null;
  itemError: string | null;
};

type BoardEvent =
  | { type: "select"; id: number }
  | { type: "move"; id: number; dir: Direction }
  | { type: "addCard"; title: string }
  | { type: "rename"; title: string }
  | { type: "archive" }
  | { type: "toggle"; itemId: number }
  | { type: "addItem"; text: string }
  | { type: "retry"; column: Column }
  | { type: "retryChecklist" }
  | WriteEvent;

const sources = (cols: Record<Column, ColumnRef>): Record<Column, Source<Card[]>> => {
  const src = (c: Column) => cols[c].getSnapshot().context;
  return { todo: src("todo"), doing: src("doing"), done: src("done") };
};
const viewOf = (context: BoardContext): BoardView => deriveBoard(sources(context.cols), context.ops);
const isReady = (ref: ColumnRef) => ref.getSnapshot().matches("ready");

/** The target of a move, or null when the card has nowhere to go (or may not go there now). */
export function moveTarget(
  view: BoardView, ready: (c: Column) => boolean, id: number, dir: Direction,
): { from: Column; to: Column; index: number } | null {
  const at = locate(view.cards, id);
  if (!at) return null;
  const list = view.cards[at.column];
  if (dir === "up") return at.index > 0 ? { from: at.column, to: at.column, index: at.index - 1 } : null;
  if (dir === "down") return at.index < list.length - 1 ? { from: at.column, to: at.column, index: at.index + 1 } : null;
  const to = COLUMNS[COLUMNS.indexOf(at.column) + (dir === "left" ? -1 : 1)];
  if (!to || !ready(to)) return null;
  if (to === "doing" && view.cards.doing.length >= WIP_LIMIT) return null;
  return { from: at.column, to, index: view.cards[to].length };
}

export const boardMachine = setup({
  types: {
    context: {} as BoardContext,
    events: {} as BoardEvent,
  },
  actors: { columnMachine, checklistMachine, writer },
}).createMachine({
  id: "board",
  context: ({ spawn }) => ({
    cols: {
      todo: spawn("columnMachine", { id: "col-todo", input: { column: "todo" } }),
      doing: spawn("columnMachine", { id: "col-doing", input: { column: "doing" } }),
      done: spawn("columnMachine", { id: "col-done", input: { column: "done" } }),
    },
    selectedId: null,
    checklist: null,
    ops: [],
    nextOpId: 1,
    moveError: null,
    addError: null,
    archiveError: null,
    renameError: null,
    itemError: null,
  }),
  on: {
    retry: { actions: enqueueActions(({ context, event, enqueue }) => enqueue.sendTo(context.cols[event.column], { type: "retry" })) },
    retryChecklist: {
      actions: enqueueActions(({ context, enqueue }) => {
        if (context.checklist) enqueue.sendTo(context.checklist, { type: "retry" });
      }),
    },

    select: {
      actions: enqueueActions(({ context, event, enqueue }) => {
        if (context.selectedId === event.id) return;
        if (context.checklist) enqueue.stopChild(context.checklist);
        enqueue.assign({
          selectedId: event.id,
          checklist: ({ spawn }) => spawn("checklistMachine", { input: { cardId: event.id } }),
          renameError: null,
          itemError: null,
        });
      }),
    },

    move: {
      actions: enqueueActions(({ context, event, enqueue }) => {
        const target = moveTarget(viewOf(context), c => isReady(context.cols[c]), event.id, event.dir);
        if (!target) return;
        const op: Op = { kind: "move", opId: context.nextOpId, accepted: PENDING, id: event.id, ...target };
        enqueue.assign({ ops: [...context.ops, op], nextOpId: context.nextOpId + 1, moveError: null });
        enqueue.spawnChild("writer", { id: `op-${op.opId}`, input: op });
      }),
    },

    addCard: {
      actions: enqueueActions(({ context, event, enqueue }) => {
        const title = event.title.trim();
        if (!title) return;
        const op: Op = { kind: "addCard", opId: context.nextOpId, accepted: PENDING, title, id: null };
        enqueue.assign({ ops: [...context.ops, op], nextOpId: context.nextOpId + 1, addError: null });
        enqueue.spawnChild("writer", { id: `op-${op.opId}`, input: op });
      }),
    },

    rename: {
      actions: enqueueActions(({ context, event, enqueue }) => {
        const title = event.title.trim();
        if (!title || context.selectedId === null || !locate(viewOf(context).cards, context.selectedId)) return;
        const op: Op = { kind: "rename", opId: context.nextOpId, accepted: PENDING, id: context.selectedId, title };
        enqueue.assign({ ops: [...context.ops, op], nextOpId: context.nextOpId + 1, renameError: null });
        enqueue.spawnChild("writer", { id: `op-${op.opId}`, input: op });
      }),
    },

    archive: {
      actions: enqueueActions(({ context, enqueue }) => {
        if (context.selectedId === null) return;
        const at = locate(viewOf(context).cards, context.selectedId);
        if (!at) return;
        const op: Op = { kind: "archive", opId: context.nextOpId, accepted: PENDING, id: context.selectedId, from: at.column };
        if (context.checklist) enqueue.stopChild(context.checklist);
        enqueue.assign({
          ops: [...context.ops, op], nextOpId: context.nextOpId + 1,
          selectedId: null, checklist: null, archiveError: null, renameError: null, itemError: null,
        });
        enqueue.spawnChild("writer", { id: `op-${op.opId}`, input: op });
      }),
    },

    toggle: {
      actions: enqueueActions(({ context, event, enqueue }) => {
        const cardId = context.selectedId;
        if (cardId === null || !context.checklist) return;
        const snap = context.checklist.getSnapshot();
        if (!snap.matches("ready")) return;
        const item = deriveChecklist(cardId, snap.context, context.ops).items.find(i => i.id === event.itemId);
        if (!item) return;
        const done = !item.done;
        const op: Op = { kind: "toggle", opId: context.nextOpId, accepted: PENDING, cardId, itemId: item.id, done, from: item.done };
        enqueue.assign({ ops: [...context.ops, op], nextOpId: context.nextOpId + 1, itemError: null });
        enqueue.spawnChild("writer", { id: `op-${op.opId}`, input: op });
      }),
    },

    addItem: {
      actions: enqueueActions(({ context, event, enqueue }) => {
        const text = event.text.trim();
        const cardId = context.selectedId;
        if (!text || cardId === null || !context.checklist?.getSnapshot().matches("ready")) return;
        const op: Op = { kind: "addItem", opId: context.nextOpId, accepted: PENDING, cardId, text, item: null };
        enqueue.assign({ ops: [...context.ops, op], nextOpId: context.nextOpId + 1, itemError: null });
        enqueue.spawnChild("writer", { id: `op-${op.opId}`, input: op });
      }),
    },

    "write.ok": {
      actions: enqueueActions(({ context, event, enqueue }) => {
        const op = context.ops.find(o => o.opId === event.opId);
        if (!op) return;
        enqueue.stopChild(`op-${op.opId}`);
        const accepted = nextTicket();
        let done: Op = { ...op, accepted };
        if (done.kind === "addCard") done = { ...done, id: event.result.id ?? null };
        if (done.kind === "addItem") done = { ...done, item: event.result.item ?? null };
        const confirmed = done;
        enqueue.assign({ ops: context.ops.map(o => (o.opId === op.opId ? confirmed : o)) });
        refreshAfter(context, op, enqueue.sendTo);
      }),
    },

    "write.fail": {
      actions: enqueueActions(({ context, event, enqueue }) => {
        const op = context.ops.find(o => o.opId === event.opId);
        if (!op) return;
        enqueue.stopChild(`op-${op.opId}`);
        enqueue.assign({ ops: withoutOp(context.ops, op) });
        switch (op.kind) {
          case "move": enqueue.assign({ moveError: event.message }); break;
          case "addCard": enqueue.assign({ addError: event.message }); break;
          case "archive": enqueue.assign({ archiveError: event.message }); break;
          case "rename": if (context.selectedId === op.id) enqueue.assign({ renameError: event.message }); break;
          case "toggle":
          case "addItem": if (context.selectedId === op.cardId) enqueue.assign({ itemError: event.message }); break;
        }
        refreshAfter(context, op, enqueue.sendTo);
      }),
    },
  },
});

/**
 * The ops without a declined one. A later toggle of the same item was made over the declined one, so it now starts
 * from where the declined one started (that keeps the card's done count right).
 */
function withoutOp(ops: Op[], declined: Op): Op[] {
  let from = declined.kind === "toggle" ? declined.from : null;
  return ops.flatMap(o => {
    if (o === declined) return [];
    if (from !== null && declined.kind === "toggle" && o.kind === "toggle" && o.cardId === declined.cardId && o.itemId === declined.itemId) {
      const rebased = { ...o, from };
      from = null;
      return [rebased];
    }
    return [o];
  });
}

/** After the server answers a write, ask again for what it touched: others may have changed it meanwhile. */
function refreshAfter(
  context: BoardContext, op: Op,
  sendTo: (ref: ColumnRef | ChecklistRef, event: { type: "refresh" }) => void,
) {
  const columns = new Set<Column>();
  const cardColumn = (id: number) => locate(viewOf(context).cards, id)?.column;
  switch (op.kind) {
    case "move": columns.add(op.from).add(op.to); break;
    case "archive": columns.add(op.from); break;
    case "addCard": columns.add("todo"); break;
    case "rename": { const c = cardColumn(op.id); if (c) columns.add(c); break; }
    case "toggle":
    case "addItem": {
      const c = cardColumn(op.cardId);
      if (c) columns.add(c);
      if (context.checklist && context.checklist.getSnapshot().context.cardId === op.cardId) sendTo(context.checklist, { type: "refresh" });
      break;
    }
  }
  for (const c of columns) sendTo(context.cols[c], { type: "refresh" });
}

export type BoardRef = ActorRefFrom<typeof boardMachine>;
