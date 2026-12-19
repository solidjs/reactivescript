import { fromPromise, sendParent, setup } from "xstate";
import * as api from "./api.js";
import type { Column, Item } from "./api.js";

/** A write the app sends to the server. Each one runs in its own actor. */
export type WriteRequest =
  | { kind: "move"; cardId: number; column: Column; index: number }
  | { kind: "rename"; cardId: number; title: string }
  | { kind: "addCard"; column: Column; title: string }
  | { kind: "archive"; cardId: number }
  | { kind: "toggle"; cardId: number; itemId: number; done: boolean; prev: boolean }
  | { kind: "addItem"; cardId: number; text: string }
  | { kind: "restore"; cardId: number };

/** What the server answered to an accepted write. */
export type WriteResult = { id?: number; title?: string; column?: string; index?: number; item?: Item };

/** Events a write actor sends to its parent once the server has answered. */
export type WriteEvent =
  | { type: "write.accepted"; opId: number; result: WriteResult }
  | { type: "write.declined"; opId: number; message: string };

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "request failed";
}

async function perform(request: WriteRequest): Promise<WriteResult> {
  switch (request.kind) {
    case "move": {
      const r = await api.moveCard(request.cardId, request.column, request.index);
      return { id: r.id, column: r.column, index: r.index };
    }
    case "rename": {
      const r = await api.renameCard(request.cardId, request.title);
      return { id: r.id, title: r.title };
    }
    case "addCard": {
      const r = await api.addCard(request.column, request.title);
      return { id: r.id, title: r.title };
    }
    case "archive":
      await api.archiveCard(request.cardId);
      return {};
    case "toggle":
      await api.toggleItem(request.cardId, request.itemId, request.done);
      return {};
    case "addItem": {
      const item = await api.addItem(request.cardId, request.text);
      return { item };
    }
    case "restore":
      await api.restoreCard(request.cardId);
      return {};
  }
}

export const writeId = (opId: number) => `write-${opId}`;

/**
 * One server write: sends the request, then tells the parent whether the server accepted or declined it.
 * When the parent stops (its page is left), this actor stops too and the answer is dropped.
 */
export const writeMachine = setup({
  types: {
    input: {} as { opId: number; request: WriteRequest },
    context: {} as { opId: number; request: WriteRequest },
  },
  actors: {
    perform: fromPromise<WriteResult, WriteRequest>(({ input }) => perform(input)),
  },
}).createMachine({
  id: "write",
  context: ({ input }) => ({ opId: input.opId, request: input.request }),
  initial: "sending",
  states: {
    sending: {
      invoke: {
        src: "perform",
        input: ({ context }) => context.request,
        onDone: {
          target: "accepted",
          actions: sendParent(({ context, event }): WriteEvent => ({
            type: "write.accepted",
            opId: context.opId,
            result: event.output,
          })),
        },
        onError: {
          target: "declined",
          actions: sendParent(({ context, event }): WriteEvent => ({
            type: "write.declined",
            opId: context.opId,
            message: errorMessage(event.error),
          })),
        },
      },
    },
    accepted: { type: "final" },
    declined: { type: "final" },
  },
});
