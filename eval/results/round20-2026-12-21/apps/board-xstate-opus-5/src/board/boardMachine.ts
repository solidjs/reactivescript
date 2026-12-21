import { assertEvent, assign, enqueueActions, fromPromise, setup } from "xstate";
import * as api from "../api";
import type { Card, Column, Item } from "../api";
import { createWriter, type WriteDoneEvent, type WriteFailedEvent } from "../writer";
import {
  COLUMNS,
  acceptMove,
  appendCard,
  errorMessage,
  locate,
  mapCard,
  moveTarget,
  removeCard,
  toggleBaseDelta,
  viewChecklist,
  viewColumns,
  type Columns,
  type Direction,
  type Op,
  type OpResult,
} from "./model";

/**
 * Freshness bookkeeping for one thing the page reads from the server. `seq` counts the writes that touched it (when
 * they start and when they settle); an answer to a read asked at an older `seq` may predate one of those writes.
 * `dirty` asks for a re-read once no write is out.
 */
type Freshness = { seq: number; fetchSeq: number; dirty: boolean };

type ColumnState = Freshness & { cards: Card[]; ready: boolean; error: string | null };

export type BoardContext = {
  cols: Record<Column, ColumnState>;
  /** writes in the air, oldest first */
  ops: Op[];
  nextOpId: number;
  selectedId: number | null;
  /** the selected card's checklist as the server last gave it */
  items: Item[];
  checklistError: string | null;
  list: Freshness;
  /** the server's last known state of every checklist item seen */
  itemDone: Record<number, boolean>;
  moveError: string | null;
  addError: string | null;
  archiveError: string | null;
  renameError: { cardId: number; message: string } | null;
  itemError: { cardId: number; message: string } | null;
};

export type BoardEvent =
  | { type: "retry"; column: Column }
  | { type: "move"; id: number; dir: Direction }
  | { type: "add"; title: string }
  | { type: "select"; id: number }
  | { type: "rename"; title: string }
  | { type: "archive" }
  | { type: "toggle"; itemId: number }
  | { type: "addItem"; text: string }
  | WriteDoneEvent<Op, OpResult>
  | WriteFailedEvent<Op>;

const isColumn = (c: unknown): c is Column => c === "todo" || c === "doing" || c === "done";

async function performOp(op: Op): Promise<OpResult> {
  switch (op.kind) {
    case "move": {
      const r = await api.moveCard(op.id, op.to, op.index);
      return {
        kind: "move",
        column: isColumn(r?.column) ? r.column : op.to,
        index: typeof r?.index === "number" ? r.index : op.index,
      };
    }
    case "rename": {
      const r = await api.renameCard(op.id, op.title);
      return { kind: "rename", title: typeof r?.title === "string" ? r.title : op.title };
    }
    case "archive":
      await api.archiveCard(op.id);
      return { kind: "archive" };
    case "add": {
      const r = await api.addCard("todo", op.title);
      return { kind: "add", id: r.id, title: typeof r.title === "string" ? r.title : op.title };
    }
    case "toggle": {
      const r = await api.toggleItem(op.cardId, op.itemId, op.done);
      return { kind: "toggle", done: typeof r?.done === "boolean" ? r.done : op.done };
    }
    case "addItem": {
      const r = await api.addItem(op.cardId, op.text);
      return {
        kind: "addItem",
        item: { id: r.id, text: typeof r.text === "string" ? r.text : op.text, done: r.done === true },
      };
    }
  }
}

const emptyColumn = (): ColumnState => ({ cards: [], ready: false, error: null, seq: 0, fetchSeq: 0, dirty: false });

export const baseColumns = (context: BoardContext): Columns<Card> => ({
  todo: context.cols.todo.cards,
  doing: context.cols.doing.cards,
  done: context.cols.done.cards,
});

export const readyColumns = (context: BoardContext): Record<Column, boolean> => ({
  todo: context.cols.todo.ready,
  doing: context.cols.doing.ready,
  done: context.cols.done.ready,
});

/** the board as shown */
export const viewBoard = (context: BoardContext) => viewColumns(baseColumns(context), context.ops, context.itemDone);

/** the selected card's checklist as shown */
export const viewItems = (context: BoardContext) =>
  context.selectedId === null ? [] : viewChecklist(context.selectedId, context.items, context.ops);

function patchColumn(cols: BoardContext["cols"], col: Column, patch: Partial<ColumnState>): BoardContext["cols"] {
  return { ...cols, [col]: { ...cols[col], ...patch } };
}

const isItemOp = (op: Op): op is Extract<Op, { kind: "toggle" | "addItem" }> => op.kind === "toggle" || op.kind === "addItem";

/** what starting `op` does to the context: it goes in the air, and what it touches gets a new seq */
function begin(context: BoardContext, op: Op): Partial<BoardContext> {
  let cols = context.cols;
  for (const col of op.cols) cols = patchColumn(cols, col, { seq: cols[col].seq + 1 });
  const list = isItemOp(op) && op.cardId === context.selectedId ? { ...context.list, seq: context.list.seq + 1 } : context.list;
  return { ops: [...context.ops, op], nextOpId: context.nextOpId + 1, cols, list };
}

/** what settling `op` does: it leaves the air, and what it touched is to be read again */
function settle(context: BoardContext, op: Op, cards: Columns<Card>, extraCols: Column[] = []): Partial<BoardContext> {
  const touched = new Set([...op.cols, ...extraCols]);
  const cols = { ...context.cols };
  for (const col of COLUMNS) {
    cols[col] = touched.has(col)
      ? { ...cols[col], cards: cards[col], seq: cols[col].seq + 1, dirty: true }
      : { ...cols[col], cards: cards[col] };
  }
  const list = isItemOp(op) && op.cardId === context.selectedId
    ? { ...context.list, seq: context.list.seq + 1, dirty: true }
    : context.list;
  return { cols, list, ops: context.ops.filter(o => o.opId !== op.opId) };
}

const writerId = (op: Op) => `write-${op.opId}`;

const boardSetup = setup({
  types: {
    context: {} as BoardContext,
    events: {} as BoardEvent,
  },
  actors: {
    fetchCards: fromPromise<Card[], { column: Column }>(({ input }) => api.fetchCards(input.column)),
    fetchChecklist: fromPromise<Item[], { id: number }>(({ input }) => api.fetchChecklist(input.id)),
    writer: createWriter<Op, OpResult>(performOp),
  },
});

/** One column: it loads, may fail and be retried, and once shown is read again after writes that touched it. */
const columnRegion = (col: Column) =>
  boardSetup.createStateConfig({
    initial: "loading",
    states: {
      loading: {
        entry: assign(({ context }) => ({
          cols: patchColumn(context.cols, col, { ready: false, error: null, dirty: false, fetchSeq: context.cols[col].seq }),
        })),
        invoke: {
          src: "fetchCards",
          input: { column: col },
          onDone: {
            target: "ready",
            actions: assign(({ context, event }) => ({
              cols: patchColumn(context.cols, col, {
                cards: event.output,
                ready: true,
                // a write may have touched it while it loaded: show it, and read it again
                dirty: context.cols[col].seq !== context.cols[col].fetchSeq,
              }),
            })),
          },
          onError: {
            target: "failed",
            actions: assign(({ context, event }) => ({
              cols: patchColumn(context.cols, col, { error: errorMessage(event.error) }),
            })),
          },
        },
      },
      failed: {
        on: {
          retry: { guard: ({ event }) => event.column === col, target: "loading" },
        },
      },
      ready: {
        initial: "idle",
        states: {
          idle: {
            always: {
              guard: ({ context }) => context.cols[col].dirty && context.ops.length === 0,
              target: "refreshing",
            },
          },
          refreshing: {
            entry: assign(({ context }) => ({
              cols: patchColumn(context.cols, col, { dirty: false, fetchSeq: context.cols[col].seq }),
            })),
            invoke: {
              src: "fetchCards",
              input: { column: col },
              onDone: [
                {
                  guard: ({ context }) => context.cols[col].seq === context.cols[col].fetchSeq,
                  target: "idle",
                  actions: assign(({ context, event }) => ({
                    cols: patchColumn(context.cols, col, { cards: event.output }),
                  })),
                },
                {
                  // a write started or settled since it was asked: the answer may be out of date
                  target: "idle",
                  actions: assign(({ context }) => ({ cols: patchColumn(context.cols, col, { dirty: true }) })),
                },
              ],
              // keep showing what we have
              onError: { target: "idle" },
            },
          },
        },
      },
    },
  });

const rememberItems = (itemDone: Record<number, boolean>, items: Item[]) => {
  const next = { ...itemDone };
  for (const i of items) next[i.id] = i.done;
  return next;
};

const selectCard = {
  guard: ({ context, event }: { context: BoardContext; event: BoardEvent }) =>
    event.type === "select" && event.id !== context.selectedId && locate(viewBoard(context), event.id) !== null,
  target: "#board.detail.selected" as const,
  actions: boardSetup.assign(({ event }) => {
    assertEvent(event, "select");
    return { selectedId: event.id, items: [], checklistError: null, renameError: null, itemError: null };
  }),
};

export const boardMachine = boardSetup.createMachine({
  id: "board",
  type: "parallel",
  context: {
    cols: { todo: emptyColumn(), doing: emptyColumn(), done: emptyColumn() },
    ops: [],
    nextOpId: 1,
    selectedId: null,
    items: [],
    checklistError: null,
    list: { seq: 0, fetchSeq: 0, dirty: false },
    itemDone: {},
    moveError: null,
    addError: null,
    archiveError: null,
    renameError: null,
    itemError: null,
  },
  on: {
    move: {
      actions: enqueueActions(({ context, event, enqueue }) => {
        assertEvent(event, "move");
        const view = viewBoard(context);
        const from = locate(view, event.id);
        const target = moveTarget(view, readyColumns(context), event.id, event.dir);
        if (!from || !target || target.blocked) return;
        const op: Op = {
          kind: "move",
          opId: context.nextOpId,
          id: event.id,
          to: target.to,
          index: target.index,
          cols: from.col === target.to ? [from.col] : [from.col, target.to],
        };
        enqueue.assign({ ...begin(context, op), moveError: null });
        enqueue.spawnChild("writer", { id: writerId(op), input: { op } });
      }),
    },
    add: {
      actions: enqueueActions(({ context, event, enqueue }) => {
        assertEvent(event, "add");
        const title = event.title.trim();
        if (!title || !context.cols.todo.ready) return;
        const op: Op = { kind: "add", opId: context.nextOpId, title, cols: ["todo"] };
        enqueue.assign({ ...begin(context, op), addError: null });
        enqueue.spawnChild("writer", { id: writerId(op), input: { op } });
      }),
    },
    "write.done": {
      actions: assign(({ context, event }) => {
        assertEvent(event, "write.done");
        const { op, result } = event;
        let cards = baseColumns(context);
        let { itemDone, items } = context;
        const extra: Column[] = [];
        if (op.kind === "move" && result.kind === "move") {
          cards = acceptMove(cards, op.id, result, op.to);
          extra.push(result.column);
        } else if (op.kind === "rename" && result.kind === "rename") {
          cards = mapCard(cards, op.id, c => ({ ...c, title: result.title }));
        } else if (op.kind === "archive") {
          cards = removeCard(cards, op.id);
        } else if (op.kind === "add" && result.kind === "add") {
          cards = appendCard(cards, "todo", { id: result.id, title: result.title, done: 0, total: 0 });
        } else if (op.kind === "toggle" && result.kind === "toggle") {
          const delta = toggleBaseDelta(itemDone, context.ops, op.itemId, result.done);
          cards = mapCard(cards, op.cardId, c => ({ ...c, done: c.done + delta }));
          itemDone = { ...itemDone, [op.itemId]: result.done };
          if (op.cardId === context.selectedId) {
            items = items.map(i => (i.id === op.itemId ? { ...i, done: result.done } : i));
          }
        } else if (op.kind === "addItem" && result.kind === "addItem") {
          const { item } = result;
          cards = mapCard(cards, op.cardId, c => ({ ...c, total: c.total + 1, done: c.done + Number(item.done) }));
          itemDone = { ...itemDone, [item.id]: item.done };
          if (op.cardId === context.selectedId && !items.some(i => i.id === item.id)) items = [...items, item];
        }
        return { ...settle(context, op, cards, extra), itemDone, items };
      }),
    },
    "write.failed": {
      actions: assign(({ context, event }) => {
        assertEvent(event, "write.failed");
        const { op, message } = event;
        const settled = settle(context, op, baseColumns(context));
        switch (op.kind) {
          case "move":
            return { ...settled, moveError: message };
          case "add":
            return { ...settled, addError: message };
          case "archive":
            return { ...settled, archiveError: message };
          case "rename":
            return { ...settled, renameError: { cardId: op.id, message } };
          case "toggle":
          case "addItem":
            return { ...settled, itemError: { cardId: op.cardId, message } };
        }
      }),
    },
  },
  states: {
    columns: {
      type: "parallel",
      states: {
        todo: columnRegion("todo"),
        doing: columnRegion("doing"),
        done: columnRegion("done"),
      },
    },
    detail: {
      initial: "none",
      states: {
        none: {
          on: { select: selectCard },
        },
        selected: {
          initial: "loading",
          on: {
            // re-entering `selected` starts the newly selected card's checklist afresh
            select: { ...selectCard, reenter: true },
            rename: {
              actions: enqueueActions(({ context, event, enqueue }) => {
                const title = event.title.trim();
                const id = context.selectedId;
                if (!title || id === null) return;
                const at = locate(viewBoard(context), id);
                if (!at) return;
                const op: Op = { kind: "rename", opId: context.nextOpId, id, title, cols: [at.col] };
                enqueue.assign({ ...begin(context, op), renameError: null });
                enqueue.spawnChild("writer", { id: writerId(op), input: { op } });
              }),
            },
            archive: {
              target: "none",
              actions: enqueueActions(({ context, enqueue }) => {
                const id = context.selectedId;
                const at = id === null ? null : locate(viewBoard(context), id);
                if (id === null || !at) {
                  enqueue.assign({ selectedId: null });
                  return;
                }
                const op: Op = { kind: "archive", opId: context.nextOpId, id, cols: [at.col] };
                enqueue.assign({ ...begin(context, op), archiveError: null, selectedId: null, items: [] });
                enqueue.spawnChild("writer", { id: writerId(op), input: { op } });
              }),
            },
          },
          states: {
            loading: {
              entry: assign(({ context }) => ({ list: { ...context.list, dirty: false, fetchSeq: context.list.seq } })),
              invoke: {
                src: "fetchChecklist",
                input: ({ context }) => ({ id: context.selectedId ?? 0 }),
                onDone: {
                  target: "ready",
                  actions: assign(({ context, event }) => ({
                    items: event.output,
                    itemDone: rememberItems(context.itemDone, event.output),
                    list: { ...context.list, dirty: context.list.seq !== context.list.fetchSeq },
                  })),
                },
                onError: {
                  target: "failed",
                  actions: assign(({ event }) => ({ checklistError: errorMessage(event.error) })),
                },
              },
            },
            failed: {},
            ready: {
              initial: "idle",
              on: {
                toggle: {
                  actions: enqueueActions(({ context, event, enqueue }) => {
                    const cardId = context.selectedId;
                    if (cardId === null) return;
                    const row = viewItems(context).find(r => r.id === event.itemId);
                    if (!row) return;
                    const at = locate(viewBoard(context), cardId);
                    const op: Op = {
                      kind: "toggle",
                      opId: context.nextOpId,
                      cardId,
                      itemId: event.itemId,
                      done: !row.done,
                      prev: row.done,
                      cols: at ? [at.col] : [],
                    };
                    enqueue.assign({ ...begin(context, op), itemError: null });
                    enqueue.spawnChild("writer", { id: writerId(op), input: { op } });
                  }),
                },
                addItem: {
                  actions: enqueueActions(({ context, event, enqueue }) => {
                    const cardId = context.selectedId;
                    const text = event.text.trim();
                    if (cardId === null || !text) return;
                    const at = locate(viewBoard(context), cardId);
                    const op: Op = { kind: "addItem", opId: context.nextOpId, cardId, text, cols: at ? [at.col] : [] };
                    enqueue.assign({ ...begin(context, op), itemError: null });
                    enqueue.spawnChild("writer", { id: writerId(op), input: { op } });
                  }),
                },
              },
              states: {
                idle: {
                  always: {
                    guard: ({ context }) => context.list.dirty && context.ops.length === 0,
                    target: "refreshing",
                  },
                },
                refreshing: {
                  entry: assign(({ context }) => ({ list: { ...context.list, dirty: false, fetchSeq: context.list.seq } })),
                  invoke: {
                    src: "fetchChecklist",
                    input: ({ context }) => ({ id: context.selectedId ?? 0 }),
                    onDone: [
                      {
                        guard: ({ context }) => context.list.seq === context.list.fetchSeq,
                        target: "idle",
                        actions: assign(({ context, event }) => ({
                          items: event.output,
                          itemDone: rememberItems(context.itemDone, event.output),
                        })),
                      },
                      {
                        target: "idle",
                        actions: assign(({ context }) => ({ list: { ...context.list, dirty: true } })),
                      },
                    ],
                    onError: { target: "idle" },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
});
