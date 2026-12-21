import { fromPromise, sendParent, setup } from "xstate";
import * as api from "./api.js";
import { messageOf, type Op, type WriteResult } from "./model";

/** Sends one write to the server. */
export const callApi = fromPromise<WriteResult, Op>(async ({ input: op }) => {
  switch (op.kind) {
    case "move": {
      const r = await api.moveCard(op.cardId, op.column, op.index);
      return { kind: "move", column: r.column, index: r.index };
    }
    case "add": {
      const r = await api.addCard(op.column, op.title);
      return { kind: "add", id: r.id, title: r.title };
    }
    case "rename": {
      const r = await api.renameCard(op.cardId, op.title);
      return { kind: "rename", title: r.title };
    }
    case "archive":
      await api.archiveCard(op.cardId);
      return { kind: "archive" };
    case "toggle": {
      const r = await api.toggleItem(op.cardId, op.itemId, op.done);
      return { kind: "toggle", done: r.done };
    }
    case "addItem": {
      const item = await api.addItem(op.cardId, op.text);
      return { kind: "addItem", item };
    }
    case "restore":
      await api.restoreCard(op.cardId);
      return { kind: "restore" };
  }
});

export type WriteEvent =
  | { type: "write.accepted"; seq: number; result: WriteResult }
  | { type: "write.declined"; seq: number; message: string };

/**
 * One write in flight, spawned by a page's machine. It reports the server's answer to its parent, tagged with the
 * write's sequence number, and then stops.
 */
export const writeMachine = setup({
  types: {
    context: {} as { op: Op },
    input: {} as Op,
  },
  actors: { callApi },
}).createMachine({
  id: "write",
  context: ({ input }) => ({ op: input }),
  initial: "sending",
  states: {
    sending: {
      invoke: {
        src: "callApi",
        input: ({ context }) => context.op,
        onDone: {
          target: "answered",
          actions: sendParent(({ context, event }): WriteEvent => ({ type: "write.accepted", seq: context.op.seq, result: event.output })),
        },
        onError: {
          target: "answered",
          actions: sendParent(({ context, event }): WriteEvent => ({ type: "write.declined", seq: context.op.seq, message: messageOf(event.error) })),
        },
      },
    },
    answered: { type: "final" },
  },
});
