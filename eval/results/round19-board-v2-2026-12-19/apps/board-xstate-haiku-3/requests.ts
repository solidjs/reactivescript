import { fromPromise, sendParent, setup } from "xstate";
import * as api from "./api";
import type { Column } from "./api";

/** every server call the app makes, as data, so that a request is an XState actor input */
export type ServerCall =
  | { op: "fetchCards"; column: Column }
  | { op: "moveCard"; id: number; column: Column; index: number }
  | { op: "renameCard"; id: number; title: string }
  | { op: "addCard"; column: Column; title: string }
  | { op: "archiveCard"; id: number }
  | { op: "fetchChecklist"; id: number }
  | { op: "toggleItem"; cardId: number; itemId: number; done: boolean }
  | { op: "addItem"; cardId: number; text: string }
  | { op: "fetchArchived" }
  | { op: "restoreCard"; id: number };

export type Result = { ok: true; value: unknown } | { ok: false; message: string };

export type Settled = { type: "settled"; opId: number; result: Result };

export function settledEvent(opId: number, result: Result): Settled {
  return { type: "settled", opId, result };
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function runCall(call: ServerCall): Promise<unknown> {
  switch (call.op) {
    case "fetchCards":
      return api.fetchCards(call.column);
    case "moveCard":
      return api.moveCard(call.id, call.column, call.index);
    case "renameCard":
      return api.renameCard(call.id, call.title);
    case "addCard":
      return api.addCard(call.column, call.title);
    case "archiveCard":
      return api.archiveCard(call.id);
    case "fetchChecklist":
      return api.fetchChecklist(call.id);
    case "toggleItem":
      return api.toggleItem(call.cardId, call.itemId, call.done);
    case "addItem":
      return api.addItem(call.cardId, call.text);
    case "fetchArchived":
      return api.fetchArchived();
    case "restoreCard":
      return api.restoreCard(call.id);
  }
}

/**
 * One server request. A page spawns one of these per write or read; it runs the call and reports the
 * outcome to its parent as a `settled` event carrying the op id, so that concurrent requests never
 * share a single slot in the parent's state.
 */
export const requestMachine = setup({
  types: {
    input: {} as { opId: number; call: ServerCall },
    context: {} as { opId: number; call: ServerCall },
  },
  actors: {
    call: fromPromise<unknown, ServerCall>(({ input }) => runCall(input)),
  },
}).createMachine({
  id: "request",
  context: ({ input }) => ({ opId: input.opId, call: input.call }),
  initial: "running",
  states: {
    running: {
      invoke: {
        src: "call",
        input: ({ context }) => context.call,
        onDone: {
          target: "finished",
          actions: sendParent(({ context, event }) =>
            settledEvent(context.opId, { ok: true, value: event.output }),
          ),
        },
        onError: {
          target: "finished",
          actions: sendParent(({ context, event }) =>
            settledEvent(context.opId, { ok: false, message: errorMessage(event.error) }),
          ),
        },
      },
    },
    finished: { type: "final" },
  },
});
