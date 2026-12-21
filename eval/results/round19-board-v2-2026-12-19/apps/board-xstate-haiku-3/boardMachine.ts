import { assign, setup } from "xstate";
import type { Card, Column, Item } from "./api";
import { requestMachine, type Result } from "./requests";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

export type CardView = {
  /** stable React key; a card added here has no id until the server answers */
  key: string;
  id: number | null;
  title: string;
  done: number;
  total: number;
  /** server writes in flight for this card (moves, adds); a column reload keeps such cards */
  busy: number;
};

export type ColumnState = {
  status: "loading" | "ready" | "error";
  cards: CardView[];
  error: string;
  /** op id of the load that is current for this column; answers to older loads are ignored */
  loadOp: number;
};

export type ItemView = { key: string; id: number | null; text: string; done: boolean };

export type Checklist = {
  cardId: number;
  loadOp: number;
  status: "loading" | "ready" | "error";
  items: ItemView[];
  error: string;
};

export type Columns = Record<Column, ColumnState>;

/** what a settled request needs in order to be applied or undone */
export type Pending =
  | { kind: "load"; column: Column }
  | { kind: "move"; cardId: number; from: { column: Column; index: number } }
  | { kind: "add"; key: string }
  | { kind: "rename"; cardId: number; previous: string }
  | { kind: "archive"; cardId: number; column: Column; index: number; card: CardView }
  | { kind: "checklist"; cardId: number }
  | { kind: "toggle"; cardId: number; itemId: number; done: boolean }
  | { kind: "addItem"; cardId: number; key: string };

export type BoardContext = {
  nextOp: number;
  ops: Record<number, Pending>;
  columns: Columns;
  selectedId: number | null;
  checklist: Checklist | null;
  moveError: string;
  addError: string;
  renameError: string;
  itemError: string;
  archiveError: string;
};

export type BoardEvent =
  | { type: "retry"; column: Column }
  | { type: "move"; cardId: number; dir: "left" | "right" | "up" | "down" }
  | { type: "addCard"; title: string }
  | { type: "select"; cardId: number }
  | { type: "rename"; title: string }
  | { type: "archive" }
  | { type: "toggleItem"; itemId: number }
  | { type: "addItem"; text: string }
  | { type: "settled"; opId: number; result: Result };

const loadingColumn: ColumnState = { status: "loading", cards: [], error: "", loadOp: 0 };

export function locate(columns: Columns, cardId: number) {
  for (const column of COLUMNS) {
    const index = columns[column].cards.findIndex((card) => card.id === cardId);
    if (index >= 0) return { column, index, card: columns[column].cards[index] };
  }
  return undefined;
}

/** maps the cards matching `match`; `update` returning null removes the card */
function mapCards(
  columns: Columns,
  match: (card: CardView) => boolean,
  update: (card: CardView) => CardView | null,
): Columns {
  const next = { ...columns };
  for (const column of COLUMNS) {
    if (!columns[column].cards.some(match)) continue;
    const cards: CardView[] = [];
    for (const card of columns[column].cards) {
      if (!match(card)) {
        cards.push(card);
        continue;
      }
      const updated = update(card);
      if (updated) cards.push(updated);
    }
    next[column] = { ...columns[column], cards };
  }
  return next;
}

function insertCard(columns: Columns, column: Column, index: number, card: CardView): Columns {
  const next = { ...columns };
  const cards = [...columns[column].cards];
  cards.splice(Math.min(index, cards.length), 0, card);
  next[column] = { ...columns[column], cards };
  return next;
}

function setColumn(columns: Columns, column: Column, state: ColumnState): Columns {
  const next = { ...columns };
  next[column] = state;
  return next;
}

function toCardView(card: Card): CardView {
  return { key: `card-${card.id}`, id: card.id, title: card.title, done: card.done, total: card.total, busy: 0 };
}

function toItemView(item: Item): ItemView {
  return { key: `item-${item.id}`, id: item.id, text: item.text, done: item.done };
}

/** applies a settled request: confirms it, or undoes the optimistic change it stood for */
function settle(context: BoardContext, event: { opId: number; result: Result }): Partial<BoardContext> {
  const op = context.ops[event.opId];
  if (!op) return {};
  const ops = { ...context.ops };
  delete ops[event.opId];
  const { result } = event;

  switch (op.kind) {
    case "load": {
      const column = context.columns[op.column];
      if (column.loadOp !== event.opId) return { ops };
      if (!result.ok) {
        return { ops, columns: setColumn(context.columns, op.column, { ...column, status: "error", error: result.message }) };
      }
      const serverCards = (result.value as Card[]).map(toCardView);
      const serverIds = new Set(serverCards.map((card) => card.id));
      const local = column.cards.filter((card) => card.busy > 0);
      const merged = serverCards.map((server) => local.find((card) => card.id === server.id) ?? server);
      const extra = local.filter((card) => card.id === null || !serverIds.has(card.id));
      return {
        ops,
        columns: setColumn(context.columns, op.column, { ...column, status: "ready", error: "", cards: [...merged, ...extra] }),
      };
    }

    case "move": {
      const columns = mapCards(
        context.columns,
        (card) => card.id === op.cardId,
        (card) => ({ ...card, busy: card.busy - 1 }),
      );
      if (result.ok) return { ops, columns };
      let next = columns;
      const loc = locate(columns, op.cardId);
      if (loc) {
        next = mapCards(next, (card) => card.id === op.cardId, () => null);
        next = insertCard(next, op.from.column, op.from.index, loc.card);
      }
      return { ops, columns: next, moveError: `move error: ${result.message}` };
    }

    case "add": {
      if (result.ok) {
        const { id } = result.value as { id: number };
        return {
          ops,
          columns: mapCards(
            context.columns,
            (card) => card.key === op.key,
            (card) => ({ ...card, id, busy: card.busy - 1 }),
          ),
        };
      }
      return {
        ops,
        columns: mapCards(context.columns, (card) => card.key === op.key, () => null),
        addError: `add error: ${result.message}`,
      };
    }

    case "rename": {
      if (result.ok) return { ops };
      return {
        ops,
        columns: mapCards(
          context.columns,
          (card) => card.id === op.cardId,
          (card) => ({ ...card, title: op.previous }),
        ),
        renameError: context.selectedId === op.cardId ? `rename error: ${result.message}` : context.renameError,
      };
    }

    case "archive": {
      if (result.ok) return { ops };
      return {
        ops,
        columns: insertCard(context.columns, op.column, op.index, op.card),
        archiveError: `archive error: ${result.message}`,
      };
    }

    case "checklist": {
      const checklist = context.checklist;
      if (!checklist || checklist.loadOp !== event.opId) return { ops };
      if (!result.ok) return { ops, checklist: { ...checklist, status: "error", error: result.message } };
      const items = (result.value as Item[]).map(toItemView);
      const done = items.filter((item) => item.done).length;
      return {
        ops,
        checklist: { ...checklist, status: "ready", items },
        columns: mapCards(
          context.columns,
          (card) => card.id === checklist.cardId,
          (card) => ({ ...card, done, total: items.length }),
        ),
      };
    }

    case "toggle": {
      if (result.ok) return { ops };
      let checklist = context.checklist;
      if (checklist && checklist.cardId === op.cardId) {
        checklist = {
          ...checklist,
          items: checklist.items.map((item) => (item.id === op.itemId ? { ...item, done: !op.done } : item)),
        };
      }
      const delta = op.done ? -1 : 1;
      return {
        ops,
        checklist,
        columns: mapCards(
          context.columns,
          (card) => card.id === op.cardId,
          (card) => ({ ...card, done: card.done + delta }),
        ),
        itemError: context.selectedId === op.cardId ? `item error: ${result.message}` : context.itemError,
      };
    }

    case "addItem": {
      const checklist = context.checklist;
      if (result.ok) {
        const { id } = result.value as Item;
        const updated =
          checklist && checklist.cardId === op.cardId
            ? { ...checklist, items: checklist.items.map((item) => (item.key === op.key ? { ...item, id } : item)) }
            : checklist;
        return { ops, checklist: updated };
      }
      const updated =
        checklist && checklist.cardId === op.cardId
          ? { ...checklist, items: checklist.items.filter((item) => item.key !== op.key) }
          : checklist;
      return {
        ops,
        checklist: updated,
        columns: mapCards(
          context.columns,
          (card) => card.id === op.cardId,
          (card) => ({ ...card, total: card.total - 1 }),
        ),
        itemError: context.selectedId === op.cardId ? `item error: ${result.message}` : context.itemError,
      };
    }
  }
}

export const boardMachine = setup({
  types: {
    context: {} as BoardContext,
    events: {} as BoardEvent,
  },
  actors: { request: requestMachine },
}).createMachine({
  id: "board",
  context: {
    nextOp: 1,
    ops: {},
    columns: { todo: loadingColumn, doing: loadingColumn, done: loadingColumn },
    selectedId: null,
    checklist: null,
    moveError: "",
    addError: "",
    renameError: "",
    itemError: "",
    archiveError: "",
  },
  // the board asks for its three columns when it opens; leaving the page stops the machine and drops them
  entry: assign(({ context, spawn }) => {
    let nextOp = context.nextOp;
    const ops = { ...context.ops };
    const columns = { ...context.columns };
    for (const column of COLUMNS) {
      const opId = nextOp;
      nextOp += 1;
      spawn("request", { id: `op-${opId}`, input: { opId, call: { op: "fetchCards", column } } });
      ops[opId] = { kind: "load", column };
      columns[column] = { ...columns[column], status: "loading", error: "", loadOp: opId };
    }
    return { nextOp, ops, columns };
  }),
  on: {
    retry: {
      actions: assign(({ context, event, spawn }) => {
        const column = context.columns[event.column];
        if (column.status !== "error") return {};
        const opId = context.nextOp;
        spawn("request", { id: `op-${opId}`, input: { opId, call: { op: "fetchCards", column: event.column } } });
        return {
          nextOp: opId + 1,
          ops: { ...context.ops, [opId]: { kind: "load", column: event.column } },
          columns: setColumn(context.columns, event.column, { ...column, status: "loading", error: "", loadOp: opId }),
        };
      }),
    },

    move: {
      actions: assign(({ context, event, spawn }) => {
        const loc = locate(context.columns, event.cardId);
        if (!loc || loc.card.id === null) return {};
        const from = loc.column;
        const fromIndex = loc.index;
        const at = COLUMNS.indexOf(from);
        let target: Column = from;
        let index = fromIndex;
        if (event.dir === "left" || event.dir === "right") {
          const next: Column | undefined = COLUMNS[at + (event.dir === "left" ? -1 : 1)];
          if (!next) return {};
          // the work-in-progress limit: nothing goes into a full Doing
          if (next === "doing" && context.columns.doing.cards.length >= WIP_LIMIT) return {};
          target = next;
          index = context.columns[next].cards.length;
        } else if (event.dir === "up") {
          if (fromIndex === 0) return {};
          index = fromIndex - 1;
        } else {
          if (fromIndex >= context.columns[from].cards.length - 1) return {};
          index = fromIndex + 1;
        }
        const opId = context.nextOp;
        spawn("request", {
          id: `op-${opId}`,
          input: { opId, call: { op: "moveCard", id: event.cardId, column: target, index } },
        });
        const removed = mapCards(context.columns, (card) => card.id === event.cardId, () => null);
        return {
          nextOp: opId + 1,
          ops: {
            ...context.ops,
            [opId]: { kind: "move", cardId: event.cardId, from: { column: from, index: fromIndex } },
          },
          columns: insertCard(removed, target, index, { ...loc.card, busy: loc.card.busy + 1 }),
          moveError: "",
        };
      }),
    },

    addCard: {
      actions: assign(({ context, event, spawn }) => {
        const title = event.title.trim();
        if (!title) return {};
        const opId = context.nextOp;
        const key = `new-${opId}`;
        spawn("request", { id: `op-${opId}`, input: { opId, call: { op: "addCard", column: "todo", title } } });
        const card: CardView = { key, id: null, title, done: 0, total: 0, busy: 1 };
        return {
          nextOp: opId + 1,
          ops: { ...context.ops, [opId]: { kind: "add", key } },
          columns: insertCard(context.columns, "todo", context.columns.todo.cards.length, card),
          addError: "",
        };
      }),
    },

    select: {
      actions: assign(({ context, event, spawn }) => {
        if (context.selectedId === event.cardId) return {};
        const loc = locate(context.columns, event.cardId);
        if (!loc || loc.card.id === null) return {};
        const opId = context.nextOp;
        spawn("request", { id: `op-${opId}`, input: { opId, call: { op: "fetchChecklist", id: event.cardId } } });
        return {
          nextOp: opId + 1,
          ops: { ...context.ops, [opId]: { kind: "checklist", cardId: event.cardId } },
          selectedId: event.cardId,
          checklist: { cardId: event.cardId, loadOp: opId, status: "loading", items: [], error: "" },
          renameError: "",
          itemError: "",
        };
      }),
    },

    rename: {
      actions: assign(({ context, event, spawn }) => {
        const cardId = context.selectedId;
        const title = event.title.trim();
        if (cardId === null || !title) return {};
        const loc = locate(context.columns, cardId);
        if (!loc || loc.card.id === null) return {};
        const opId = context.nextOp;
        spawn("request", { id: `op-${opId}`, input: { opId, call: { op: "renameCard", id: cardId, title } } });
        return {
          nextOp: opId + 1,
          ops: { ...context.ops, [opId]: { kind: "rename", cardId, previous: loc.card.title } },
          columns: mapCards(context.columns, (card) => card.id === cardId, (card) => ({ ...card, title })),
          renameError: "",
        };
      }),
    },

    archive: {
      actions: assign(({ context, spawn }) => {
        const cardId = context.selectedId;
        if (cardId === null) return {};
        const loc = locate(context.columns, cardId);
        if (!loc || loc.card.id === null) return {};
        const opId = context.nextOp;
        spawn("request", { id: `op-${opId}`, input: { opId, call: { op: "archiveCard", id: cardId } } });
        return {
          nextOp: opId + 1,
          ops: {
            ...context.ops,
            [opId]: { kind: "archive", cardId, column: loc.column, index: loc.index, card: loc.card },
          },
          columns: mapCards(context.columns, (card) => card.id === cardId, () => null),
          selectedId: null,
          checklist: null,
          archiveError: "",
          renameError: "",
          itemError: "",
        };
      }),
    },

    toggleItem: {
      actions: assign(({ context, event, spawn }) => {
        const checklist = context.checklist;
        if (!checklist || checklist.status !== "ready") return {};
        const item = checklist.items.find((candidate) => candidate.id === event.itemId);
        if (!item) return {};
        const nowDone = !item.done;
        const opId = context.nextOp;
        spawn("request", {
          id: `op-${opId}`,
          input: { opId, call: { op: "toggleItem", cardId: checklist.cardId, itemId: event.itemId, done: nowDone } },
        });
        return {
          nextOp: opId + 1,
          ops: {
            ...context.ops,
            [opId]: { kind: "toggle", cardId: checklist.cardId, itemId: event.itemId, done: nowDone },
          },
          checklist: {
            ...checklist,
            items: checklist.items.map((candidate) =>
              candidate.id === event.itemId ? { ...candidate, done: nowDone } : candidate,
            ),
          },
          columns: mapCards(
            context.columns,
            (card) => card.id === checklist.cardId,
            (card) => ({ ...card, done: card.done + (nowDone ? 1 : -1) }),
          ),
          itemError: "",
        };
      }),
    },

    addItem: {
      actions: assign(({ context, event, spawn }) => {
        const checklist = context.checklist;
        const text = event.text.trim();
        if (!checklist || checklist.status !== "ready" || !text) return {};
        const opId = context.nextOp;
        const key = `new-item-${opId}`;
        spawn("request", { id: `op-${opId}`, input: { opId, call: { op: "addItem", cardId: checklist.cardId, text } } });
        return {
          nextOp: opId + 1,
          ops: { ...context.ops, [opId]: { kind: "addItem", cardId: checklist.cardId, key } },
          checklist: {
            ...checklist,
            items: [...checklist.items, { key, id: null, text, done: false }],
          },
          columns: mapCards(
            context.columns,
            (card) => card.id === checklist.cardId,
            (card) => ({ ...card, total: card.total + 1 }),
          ),
          itemError: "",
        };
      }),
    },

    settled: {
      actions: assign(({ context, event }) => settle(context, event)),
    },
  },
});
