import { assertEvent, enqueueActions, assign, fromPromise, sendParent, setup } from "xstate";
import * as api from "../api.js";
import type { Item as ApiItem } from "../api.js";
import { errorMessage, settledOf, without } from "../util.js";

export type Item = { key: string; id?: number; text: string; done: boolean };
type ItemOp = { kind: "toggle"; itemId: number; prev: boolean } | { kind: "add"; key: string };

export type ChecklistContext = {
  cardId: number;
  items: Item[];
  itemError?: string;
  error?: string;
  ops: Record<string, ItemOp>;
  seq: number;
};
export type ChecklistEvent = { type: "TOGGLE"; key: string } | { type: "ADD_ITEM"; text: string };

/** Tells the board the card's `done/total`, so its card and count follow the checklist at once. */
const countsOf = (cardId: number, items: Item[]) => ({
  type: "COUNTS" as const,
  cardId,
  done: items.filter((i) => i.done).length,
  total: items.length,
});

const settleItemOp = enqueueActions<ChecklistContext, ChecklistEvent, undefined>(({ context, event, enqueue }) => {
  const { actorId, outcome } = settledOf(event);
  const op = context.ops[actorId];
  if (!op) return;
  let items = context.items;
  let itemError = context.itemError;
  if (!outcome.ok) {
    itemError = `item error: ${outcome.message}`;
    items =
      op.kind === "toggle"
        ? items.map((i) => (i.id === op.itemId ? { ...i, done: op.prev } : i))
        : items.filter((i) => i.key !== op.key);
  } else if (op.kind === "add") {
    const saved = outcome.value as ApiItem;
    items = items.map((i) => (i.key === op.key ? { ...i, id: saved.id, done: saved.done } : i));
  }
  enqueue.assign({ ops: without(context.ops, actorId), items, itemError });
  enqueue.sendParent(countsOf(context.cardId, items));
});

export const checklistMachine = setup({
  types: {
    context: {} as ChecklistContext,
    events: {} as ChecklistEvent,
    input: {} as { cardId: number },
  },
  actors: {
    fetchChecklist: fromPromise<ApiItem[], { cardId: number }>(({ input }) => api.fetchChecklist(input.cardId)),
    toggleItem: fromPromise<unknown, { cardId: number; itemId: number; done: boolean }>(({ input }) =>
      api.toggleItem(input.cardId, input.itemId, input.done),
    ),
    addItem: fromPromise<ApiItem, { cardId: number; text: string }>(({ input }) => api.addItem(input.cardId, input.text)),
  },
}).createMachine({
  id: "checklist",
  context: ({ input }) => ({ cardId: input.cardId, items: [], ops: {}, seq: 0 }),
  initial: "loading",
  states: {
    loading: {
      invoke: {
        src: "fetchChecklist",
        input: ({ context }) => ({ cardId: context.cardId }),
        onDone: {
          target: "loaded",
          actions: assign({
            items: ({ event }) => event.output.map((item) => ({ key: `i${item.id}`, id: item.id, text: item.text, done: item.done })),
          }),
        },
        onError: {
          target: "error",
          actions: assign({ error: ({ event }) => errorMessage(event.error) }),
        },
      },
    },
    loaded: {
      entry: sendParent(({ context }) => countsOf(context.cardId, context.items)),
      on: {
        TOGGLE: {
          guard: ({ context, event }) => context.items.some((i) => i.key === event.key && i.id !== undefined),
          actions: enqueueActions(({ context, event, enqueue }) => {
            assertEvent(event, "TOGGLE");
            const item = context.items.find((i) => i.key === event.key);
            if (!item || item.id === undefined) return;
            const id = `item${context.seq}`;
            const done = !item.done;
            enqueue.spawnChild("toggleItem", { id, input: { cardId: context.cardId, itemId: item.id, done } });
            const items = context.items.map((i) => (i.key === event.key ? { ...i, done } : i));
            enqueue.assign({
              items,
              ops: { ...context.ops, [id]: { kind: "toggle", itemId: item.id, prev: item.done } },
              seq: context.seq + 1,
              itemError: undefined,
            });
            enqueue.sendParent(countsOf(context.cardId, items));
          }),
        },
        ADD_ITEM: {
          guard: ({ event }) => event.text.trim() !== "",
          actions: enqueueActions(({ context, event, enqueue }) => {
            assertEvent(event, "ADD_ITEM");
            const text = event.text.trim();
            const id = `item${context.seq}`;
            const key = `new${context.seq}`;
            enqueue.spawnChild("addItem", { id, input: { cardId: context.cardId, text } });
            const items = [...context.items, { key, text, done: false }];
            enqueue.assign({
              items,
              ops: { ...context.ops, [id]: { kind: "add", key } },
              seq: context.seq + 1,
              itemError: undefined,
            });
            enqueue.sendParent(countsOf(context.cardId, items));
          }),
        },
        "xstate.done.actor.*": { actions: settleItemOp },
        "xstate.error.actor.*": { actions: settleItemOp },
      },
    },
    error: {},
  },
});
