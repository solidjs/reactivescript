import { assign, fromPromise, sendParent, setup } from "xstate";
import { fetchChecklist, type Item } from "../api.js";
import type { Request } from "../server";
import { errorMessage } from "./common";

/** One checklist row. A row being added has no server id yet and is keyed by a local key. */
export type ItemView = { key: string; id: number | null; text: string; done: boolean };

export type CountsChanged = { type: "countsChanged"; cardId: number; done: number; total: number };

/** how to take an optimistic item change back when the server declines it */
export type ItemRollback = { kind: "toggle"; done: boolean } | { kind: "addItem" };

/** an item write, sent to the board, which owns the request and the card's count */
export type WriteItem = {
  type: "writeItem";
  cardId: number;
  key: string;
  request: Request;
  counts: { done: number; total: number };
  rollback: ItemRollback;
};
export type ItemAccepted = { type: "itemAccepted"; key: string; output: unknown };
export type ItemDeclined = { type: "itemDeclined"; key: string; rollback: ItemRollback; message: string };

type ChecklistContext = {
  cardId: number;
  items: ItemView[];
  draft: string;
  itemError: string | null;
  loadError: string | null;
  seq: number;
};

type ChecklistEvent =
  | { type: "typeDraft"; text: string }
  | { type: "toggle"; key: string }
  | { type: "addItem" }
  | ItemAccepted
  | ItemDeclined;

const countsOfItems = (items: ItemView[]) => ({
  done: items.filter((item) => item.done).length,
  total: items.length,
});

export const checklistMachine = setup({
  types: {
    input: {} as { cardId: number },
    context: {} as ChecklistContext,
    events: {} as ChecklistEvent,
  },
  actors: {
    loadChecklist: fromPromise<Item[], number>(({ input }) => fetchChecklist(input)),
  },
}).createMachine({
  id: "checklist",
  context: ({ input }) => ({
    cardId: input.cardId,
    items: [],
    draft: "",
    itemError: null,
    loadError: null,
    seq: 0,
  }),
  initial: "loading",
  on: {
    typeDraft: { actions: assign({ draft: ({ event }) => event.text }) },
    // the board's request for an item was accepted: a new row takes its server id
    itemAccepted: {
      actions: assign(({ context, event }) => ({
        items: context.items.map((item) => {
          if (item.key !== event.key || item.id !== null) return item;
          const created = event.output as Item;
          return { key: `i${created.id}`, id: created.id, text: created.text, done: created.done };
        }),
      })),
    },
    // the board's request for an item was declined: take the optimistic change back
    itemDeclined: {
      actions: assign(({ context, event }) => {
        const { rollback, key } = event;
        return {
          items:
            rollback.kind === "toggle"
              ? context.items.map((item) => (item.key === key ? { ...item, done: rollback.done } : item))
              : context.items.filter((item) => item.key !== key),
          itemError: `item error: ${event.message}`,
        };
      }),
    },
  },
  states: {
    loading: {
      invoke: {
        src: "loadChecklist",
        input: ({ context }) => context.cardId,
        onDone: {
          target: "loaded",
          actions: [
            assign({
              items: ({ event }) =>
                event.output.map((item) => ({ key: `i${item.id}`, id: item.id, text: item.text, done: item.done })),
            }),
            sendParent(({ context }): CountsChanged => ({
              type: "countsChanged",
              cardId: context.cardId,
              ...countsOfItems(context.items),
            })),
          ],
        },
        onError: {
          target: "failed",
          actions: assign({ loadError: ({ event }) => errorMessage(event.error) }),
        },
      },
    },
    loaded: {
      on: {
        toggle: {
          guard: ({ context, event }) => context.items.some((item) => item.key === event.key && item.id !== null),
          actions: [
            assign(({ context, event }) => ({
              items: context.items.map((item) => (item.key === event.key ? { ...item, done: !item.done } : item)),
              itemError: null,
            })),
            sendParent(({ context, event }): WriteItem => {
              const item = context.items.find((candidate) => candidate.key === event.key);
              // the guard ensures a saved item; the board gets the request and the counts after the change
              const itemId = item?.id ?? 0;
              const done = item?.done ?? false;
              return {
                type: "writeItem",
                cardId: context.cardId,
                key: event.key,
                request: { name: "toggleItem", cardId: context.cardId, itemId, done },
                counts: countsOfItems(context.items),
                rollback: { kind: "toggle", done: !done },
              };
            }),
          ],
        },
        addItem: {
          guard: ({ context }) => context.draft.trim() !== "",
          actions: [
            assign(({ context }) => {
              const seq = context.seq + 1;
              return {
                seq,
                items: [...context.items, { key: `n${seq}`, id: null, text: context.draft.trim(), done: false }],
                draft: "",
                itemError: null,
              };
            }),
            sendParent(({ context }): WriteItem => {
              const key = `n${context.seq}`;
              const item = context.items.find((candidate) => candidate.key === key);
              return {
                type: "writeItem",
                cardId: context.cardId,
                key,
                request: { name: "addItem", cardId: context.cardId, text: item?.text ?? "" },
                counts: countsOfItems(context.items),
                rollback: { kind: "addItem" },
              };
            }),
          ],
        },
      },
    },
    failed: {},
  },
});
