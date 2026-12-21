import { enqueueActions, setup } from "xstate";
import {
  addCard,
  addItem,
  archiveCard,
  fetchCards,
  fetchChecklist,
  moveCard,
  renameCard,
  toggleItem,
  type Card as ApiCard,
  type Column,
  type Item as ApiItem,
} from "./api.js";
import { nextRequestId, outcomeOf, request, type Outcome } from "./request";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const LABEL: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

export type CardView = { key: string; id?: number; title: string; done: number; total: number };
export type ItemView = { key: string; id?: number; text: string; done: boolean };
export type Load = { status: "loading" } | { status: "ready" } | { status: "error"; message: string };
export type Checklist =
  | { status: "loading"; cardId: number; token: number }
  | { status: "error"; cardId: number; token: number; message: string }
  | { status: "ready"; cardId: number; token: number; items: ItemView[] };
export type Columns = Record<Column, CardView[]>;
export type Direction = "left" | "right" | "up" | "down";

export type Context = {
  seq: number;
  columns: Columns;
  loads: Record<Column, Load>;
  selectedKey: string | null;
  checklist: Checklist | null;
  moveError: string | null;
  addError: string | null;
  renameError: string | null;
  archiveError: string | null;
  itemError: string | null;
};

/** What a request was for, so that its outcome can be settled. */
type Meta =
  | { kind: "fetch"; column: Column }
  | { kind: "move"; key: string; from: Column; fromIndex: number }
  | { kind: "add"; key: string }
  | { kind: "rename"; key: string; previous: string }
  | { kind: "archive"; card: CardView; column: Column; index: number }
  | { kind: "checklist"; token: number }
  | { kind: "toggle"; token: number; cardKey: string; itemKey: string; previous: boolean }
  | { kind: "addItem"; token: number; cardKey: string; itemKey: string };

export type BoardEvent =
  | { type: "retry"; column: Column }
  | { type: "move"; key: string; direction: Direction }
  | { type: "add"; title: string }
  | { type: "select"; key: string }
  | { type: "rename"; title: string }
  | { type: "archive" }
  | { type: "toggle"; itemKey: string }
  | { type: "addItem"; text: string };

type Input = BoardEvent | { type: "settled"; outcome: Outcome<Meta> };
type Effect = { meta: Meta; call: () => Promise<unknown> };

const SIDES: Record<Column, { left?: Column; right?: Column }> = {
  todo: { right: "doing" },
  doing: { left: "todo", right: "done" },
  done: { left: "doing" },
};

export function locate(cols: Columns, key: string) {
  for (const column of COLUMNS) {
    const index = cols[column].findIndex((card) => card.key === key);
    if (index >= 0) return { column, index, card: cols[column][index] };
  }
  return undefined;
}

/** Where a card lands when it moves in a direction: `up`/`down` swap with a neighbour, `left`/`right` go to the bottom. */
export function moveTarget(
  cols: Columns,
  column: Column,
  index: number,
  direction: Direction,
): { column: Column; index: number } | undefined {
  if (direction === "up") return index > 0 ? { column, index: index - 1 } : undefined;
  if (direction === "down") return index < cols[column].length - 1 ? { column, index: index + 1 } : undefined;
  const other = SIDES[column][direction];
  return other ? { column: other, index: cols[other].length } : undefined;
}

/** A move into Doing is refused while Doing is full, counting cards moved there that the server has not answered yet. */
export function isBlocked(cols: Columns, from: Column, to: Column): boolean {
  return to === "doing" && from !== "doing" && cols.doing.length >= WIP_LIMIT;
}

/** The move buttons a card shows: a button with nowhere to go is left out, one that is blocked is disabled. */
export function moveButtons(cols: Columns, column: Column, index: number): { direction: Direction; disabled: boolean }[] {
  const buttons: { direction: Direction; disabled: boolean }[] = [];
  for (const direction of ["left", "right", "up", "down"] as const) {
    const target = moveTarget(cols, column, index, direction);
    if (target) buttons.push({ direction, disabled: isBlocked(cols, column, target.column) });
  }
  return buttons;
}

function removeAt<T>(list: T[], index: number): T[] {
  return list.filter((_, i) => i !== index);
}

function insertAt<T>(list: T[], index: number, item: T): T[] {
  const at = Math.min(index, list.length);
  return [...list.slice(0, at), item, ...list.slice(at)];
}

function withoutCard(cols: Columns, key: string): Columns {
  const at = locate(cols, key);
  return at ? { ...cols, [at.column]: removeAt(cols[at.column], at.index) } : cols;
}

function patchCard(cols: Columns, key: string, change: (card: CardView) => CardView): Columns {
  const at = locate(cols, key);
  return at ? { ...cols, [at.column]: cols[at.column].map((c) => (c.key === key ? change(c) : c)) } : cols;
}

const toCard = (card: ApiCard): CardView => ({ key: `c${card.id}`, id: card.id, title: card.title, done: card.done, total: card.total });
const toItem = (item: ApiItem): ItemView => ({ key: `i${item.id}`, id: item.id, text: item.text, done: item.done });

const fetchEffect = (column: Column): Effect => ({ meta: { kind: "fetch", column }, call: () => fetchCards(column) });

function update(ctx: Context, input: Input): { patch: Partial<Context>; effects: Effect[] } {
  let seq = ctx.seq;
  const fresh = (prefix: string) => `${prefix}${++seq}`;
  const done = (patch: Partial<Context>, effects: Effect[] = []) => ({ patch: { ...patch, seq }, effects });
  const none = { patch: {}, effects: [] as Effect[] };
  const cols = ctx.columns;
  const selected = ctx.selectedKey === null ? undefined : locate(cols, ctx.selectedKey);

  switch (input.type) {
    case "retry":
      return done({ loads: { ...ctx.loads, [input.column]: { status: "loading" } } }, [fetchEffect(input.column)]);

    case "move": {
      const at = locate(cols, input.key);
      const target = at && moveTarget(cols, at.column, at.index, input.direction);
      if (!at || !target || at.card.id === undefined || isBlocked(cols, at.column, target.column)) return none;
      const id = at.card.id;
      const next: Columns = { ...cols, [at.column]: removeAt(cols[at.column], at.index) };
      next[target.column] = insertAt(next[target.column], target.index, at.card);
      return done({ columns: next, moveError: null }, [
        {
          meta: { kind: "move", key: at.card.key, from: at.column, fromIndex: at.index },
          call: () => moveCard(id, target.column, target.index),
        },
      ]);
    }

    case "add": {
      const title = input.title.trim();
      if (!title) return none;
      const key = fresh("n");
      const card: CardView = { key, title, done: 0, total: 0 };
      return done({ columns: { ...cols, todo: [...cols.todo, card] }, addError: null }, [
        { meta: { kind: "add", key }, call: () => addCard("todo", title) },
      ]);
    }

    case "select": {
      const at = locate(cols, input.key);
      if (!at || at.card.id === undefined || input.key === ctx.selectedKey) return none;
      const id = at.card.id;
      const token = ++seq;
      return done(
        {
          selectedKey: input.key,
          checklist: { status: "loading", cardId: id, token },
          renameError: null,
          itemError: null,
        },
        [{ meta: { kind: "checklist", token }, call: () => fetchChecklist(id) }],
      );
    }

    case "rename": {
      const title = input.title.trim();
      if (!selected || selected.card.id === undefined || !title) return none;
      const id = selected.card.id;
      return done({ columns: patchCard(cols, selected.card.key, (c) => ({ ...c, title })), renameError: null }, [
        {
          meta: { kind: "rename", key: selected.card.key, previous: selected.card.title },
          call: () => renameCard(id, title),
        },
      ]);
    }

    case "archive": {
      if (!selected || selected.card.id === undefined) return none;
      const id = selected.card.id;
      const { card, column, index } = selected;
      return done(
        {
          columns: withoutCard(cols, card.key),
          selectedKey: null,
          checklist: null,
          archiveError: null,
          renameError: null,
          itemError: null,
        },
        [{ meta: { kind: "archive", card, column, index }, call: () => archiveCard(id) }],
      );
    }

    case "toggle": {
      const cl = ctx.checklist;
      if (!cl || cl.status !== "ready" || ctx.selectedKey === null) return none;
      const item = cl.items.find((i) => i.key === input.itemKey);
      if (!item || item.id === undefined) return none;
      const itemId = item.id;
      const now = !item.done;
      const cardKey = ctx.selectedKey;
      return done(
        {
          checklist: { ...cl, items: cl.items.map((i) => (i.key === item.key ? { ...i, done: now } : i)) },
          columns: patchCard(cols, cardKey, (c) => ({ ...c, done: c.done + (now ? 1 : -1) })),
          itemError: null,
        },
        [
          {
            meta: { kind: "toggle", token: cl.token, cardKey, itemKey: item.key, previous: item.done },
            call: () => toggleItem(cl.cardId, itemId, now),
          },
        ],
      );
    }

    case "addItem": {
      const cl = ctx.checklist;
      const text = input.text.trim();
      if (!cl || cl.status !== "ready" || ctx.selectedKey === null || !text) return none;
      const cardKey = ctx.selectedKey;
      const itemKey = fresh("n");
      const item: ItemView = { key: itemKey, text, done: false };
      return done(
        {
          checklist: { ...cl, items: [...cl.items, item] },
          columns: patchCard(cols, cardKey, (c) => ({ ...c, total: c.total + 1 })),
          itemError: null,
        },
        [
          {
            meta: { kind: "addItem", token: cl.token, cardKey, itemKey },
            call: () => addItem(cl.cardId, text),
          },
        ],
      );
    }

    case "settled":
      return settle(ctx, input.outcome, done, none);
  }
}

function settle(
  ctx: Context,
  outcome: Outcome<Meta>,
  done: (patch: Partial<Context>) => { patch: Partial<Context>; effects: Effect[] },
  none: { patch: Partial<Context>; effects: Effect[] },
) {
  const { meta } = outcome;
  const cols = ctx.columns;

  switch (meta.kind) {
    case "fetch": {
      if (!outcome.ok) return done({ loads: { ...ctx.loads, [meta.column]: { status: "error", message: outcome.error } } });
      const loaded = (outcome.value as ApiCard[]).map(toCard);
      // cards added here while the column was loading stay at the bottom
      const pending = cols[meta.column].filter((c) => c.id === undefined);
      return done({
        loads: { ...ctx.loads, [meta.column]: { status: "ready" } },
        columns: { ...cols, [meta.column]: [...loaded, ...pending] },
      });
    }

    case "move": {
      if (outcome.ok) return none;
      const at = locate(cols, meta.key);
      const next = at ? { ...cols, [at.column]: removeAt(cols[at.column], at.index) } : cols;
      const back = at ? at.card : undefined;
      const columns = back ? { ...next, [meta.from]: insertAt(next[meta.from], meta.fromIndex, back) } : next;
      return done({ columns, moveError: `move error: ${outcome.error}` });
    }

    case "add": {
      if (outcome.ok) {
        const { id } = outcome.value as { id: number };
        return done({ columns: patchCard(cols, meta.key, (c) => ({ ...c, id })) });
      }
      return done({ columns: withoutCard(cols, meta.key), addError: `add error: ${outcome.error}` });
    }

    case "rename": {
      if (outcome.ok) return none;
      const previous = meta.previous;
      return done({
        columns: patchCard(cols, meta.key, (c) => ({ ...c, title: previous })),
        renameError: ctx.selectedKey === meta.key ? `rename error: ${outcome.error}` : ctx.renameError,
      });
    }

    case "archive": {
      if (outcome.ok) return none;
      const { card, column, index } = meta;
      return done({
        columns: { ...cols, [column]: insertAt(cols[column], index, card) },
        archiveError: `archive error: ${outcome.error}`,
      });
    }

    case "checklist": {
      const cl = ctx.checklist;
      if (!cl || cl.token !== meta.token || cl.status !== "loading") return none;
      if (outcome.ok) {
        return done({ checklist: { status: "ready", cardId: cl.cardId, token: cl.token, items: (outcome.value as ApiItem[]).map(toItem) } });
      }
      return done({ checklist: { status: "error", cardId: cl.cardId, token: cl.token, message: outcome.error } });
    }

    case "toggle": {
      if (outcome.ok) return none;
      // the card's count goes back, whatever checklist is showing
      const countBack = (c: CardView): CardView => ({ ...c, done: c.done + (meta.previous ? 1 : -1) });
      const cl = ctx.checklist;
      const sameList = cl !== null && cl.status === "ready" && cl.token === meta.token;
      return done({
        columns: patchCard(cols, meta.cardKey, countBack),
        checklist: sameList
          ? { ...cl, items: cl.items.map((i) => (i.key === meta.itemKey ? { ...i, done: meta.previous } : i)) }
          : ctx.checklist,
        itemError: sameList ? `item error: ${outcome.error}` : ctx.itemError,
      });
    }

    case "addItem": {
      const cl = ctx.checklist;
      const sameList = cl !== null && cl.status === "ready" && cl.token === meta.token;
      if (outcome.ok) {
        if (!sameList) return none;
        const { id } = outcome.value as { id: number };
        return done({
          checklist: { ...cl, items: cl.items.map((i) => (i.key === meta.itemKey ? { ...i, id } : i)) },
        });
      }
      return done({
        columns: patchCard(cols, meta.cardKey, (c) => ({ ...c, total: c.total - 1 })),
        checklist: sameList ? { ...cl, items: cl.items.filter((i) => i.key !== meta.itemKey) } : ctx.checklist,
        itemError: sameList ? `item error: ${outcome.error}` : ctx.itemError,
      });
    }
  }
}

function toInput(event: { type: string }): Input {
  if (event.type.startsWith("xstate.done.actor.")) return { type: "settled", outcome: outcomeOf<Meta>(event) };
  return event as BoardEvent;
}

export const boardMachine = setup({
  types: {
    context: {} as Context,
    // the done events of request actors are not in BoardEvent, so the event type stays open
    events: {} as BoardEvent | { type: string },
  },
  actors: { request },
  actions: {
    step: enqueueActions(({ context, event, enqueue }) => {
      const { patch, effects } = update(context, toInput(event));
      enqueue.assign(() => patch);
      for (const effect of effects) enqueue.spawnChild("request", { id: nextRequestId(), input: effect });
    }),
  },
}).createMachine({
  id: "board",
  context: {
    seq: 0,
    columns: { todo: [], doing: [], done: [] },
    loads: { todo: { status: "loading" }, doing: { status: "loading" }, done: { status: "loading" } },
    selectedKey: null,
    checklist: null,
    moveError: null,
    addError: null,
    renameError: null,
    archiveError: null,
    itemError: null,
  },
  entry: enqueueActions(({ enqueue }) => {
    for (const column of COLUMNS) {
      enqueue.spawnChild("request", { id: nextRequestId(), input: fetchEffect(column) });
    }
  }),
  on: {
    retry: { actions: "step" },
    move: { actions: "step" },
    add: { actions: "step" },
    select: { actions: "step" },
    rename: { actions: "step" },
    archive: { actions: "step" },
    toggle: { actions: "step" },
    addItem: { actions: "step" },
    "xstate.done.actor.*": { actions: "step" },
  },
});
