import { fromPromise, sendParent, setup } from "xstate";
import {
  addCard,
  addItem,
  archiveCard,
  fetchArchived,
  fetchCards,
  fetchChecklist,
  moveCard,
  renameCard,
  restoreCard,
  toggleItem,
} from "./api";
import type { Column } from "./api";

export type { Archived, Card, Column, Item } from "./api";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAME: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const WIP_LIMIT = 3;

/** Every server request the UI makes. Each one is an operation that a request actor carries out. */
export type Meta =
  | { kind: "loadColumn"; column: Column }
  | { kind: "loadChecklist"; cardId: number }
  | { kind: "move"; cardId: number; to: Column; index: number }
  | { kind: "add"; title: string }
  | { kind: "rename"; cardId: number; title: string }
  | { kind: "archive"; cardId: number }
  | { kind: "toggle"; cardId: number; itemId: number; done: boolean }
  | { kind: "addItem"; cardId: number; text: string }
  | { kind: "loadArchive" }
  | { kind: "restore"; cardId: number };

export interface Op {
  id: number;
  meta: Meta;
}

/** The ops still in the air, and the id the next one gets. */
export interface Queue {
  nextId: number;
  ops: Op[];
}

export type RequestInput = { opId: number; meta: Meta };

/** What a request actor tells its parent when the server has answered. */
export type Settled =
  | { type: "settled"; opId: number; ok: true; output: unknown }
  | { type: "settled"; opId: number; ok: false; message: string };

function runRequest(meta: Meta): Promise<unknown> {
  switch (meta.kind) {
    case "loadColumn":
      return fetchCards(meta.column);
    case "loadChecklist":
      return fetchChecklist(meta.cardId);
    case "move":
      return moveCard(meta.cardId, meta.to, meta.index);
    case "add":
      return addCard("todo", meta.title);
    case "rename":
      return renameCard(meta.cardId, meta.title);
    case "archive":
      return archiveCard(meta.cardId);
    case "toggle":
      return toggleItem(meta.cardId, meta.itemId, meta.done);
    case "addItem":
      return addItem(meta.cardId, meta.text);
    case "loadArchive":
      return fetchArchived();
    case "restore":
      return restoreCard(meta.cardId);
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** One request to the server. It runs once, reports to its parent, and stops. */
export const requestMachine = setup({
  types: { input: {} as RequestInput },
  actors: {
    call: fromPromise(({ input }: { input: Meta }) => runRequest(input)),
  },
}).createMachine({
  id: "request",
  context: ({ input }) => input,
  initial: "running",
  states: {
    running: {
      invoke: {
        src: "call",
        input: ({ context }) => context.meta,
        onDone: {
          target: "settled",
          actions: sendParent(
            ({ context, event }): Settled => ({ type: "settled", opId: context.opId, ok: true, output: event.output }),
          ),
        },
        onError: {
          target: "settled",
          actions: sendParent(
            ({ context, event }): Settled => ({
              type: "settled",
              opId: context.opId,
              ok: false,
              message: messageOf(event.error),
            }),
          ),
        },
      },
    },
    settled: { type: "final" },
  },
});

/** Records an op and starts its request. `start` must spawn the request actor. */
export function issue<C extends Queue>(ctx: C, start: (input: RequestInput) => void, meta: Meta): C {
  const id = ctx.nextId;
  start({ opId: id, meta });
  return { ...ctx, nextId: id + 1, ops: [...ctx.ops, { id, meta }] };
}
