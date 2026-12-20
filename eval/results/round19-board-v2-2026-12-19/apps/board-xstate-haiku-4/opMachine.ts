import { fromPromise, sendParent, setup } from "xstate";
import { addCard, addItem, archiveCard, moveCard, renameCard, restoreCard, toggleItem } from "./api";
import { errorMessage, type Op } from "./model";

/** the server call for one write */
export function runOp(op: Op): Promise<unknown> {
  switch (op.kind) {
    case "move":
      return moveCard(op.id, op.column, op.index);
    case "rename":
      return renameCard(op.id, op.title);
    case "archive":
      return archiveCard(op.id);
    case "add":
      return addCard("todo", op.title);
    case "toggle":
      return toggleItem(op.cardId, op.itemId, op.done);
    case "addItem":
      return addItem(op.cardId, op.text);
    case "restore":
      return restoreCard(op.id);
  }
}

/**
 * One write in flight. It reports to its parent once the server has answered, then stops.
 * Spawned by the page's machine, so leaving the page stops every write still in the air.
 */
export const opMachine = setup({
  types: {
    context: {} as { op: Op },
    input: {} as { op: Op },
  },
  actors: {
    run: fromPromise<unknown, { op: Op }>(({ input }) => runOp(input.op)),
  },
}).createMachine({
  context: ({ input }) => ({ op: input.op }),
  initial: "running",
  states: {
    running: {
      invoke: {
        src: "run",
        input: ({ context }) => ({ op: context.op }),
        onDone: {
          target: "settled",
          actions: sendParent(({ context, event }) => ({
            type: "op.accepted" as const,
            key: context.op.key,
            op: context.op,
            output: event.output,
          })),
        },
        onError: {
          target: "settled",
          actions: sendParent(({ context, event }) => ({
            type: "op.declined" as const,
            key: context.op.key,
            op: context.op,
            message: errorMessage(event.error),
          })),
        },
      },
    },
    settled: { type: "final" },
  },
});
