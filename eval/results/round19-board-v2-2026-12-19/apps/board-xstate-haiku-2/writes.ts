import { fromPromise, sendParent, setup } from "xstate";
import * as api from "./api.js";
import type { Column } from "./api.js";

/** A write the user made, sent to the server. */
export type Write =
  | { kind: "move"; id: number; column: Column; index: number }
  | { kind: "rename"; id: number; title: string }
  | { kind: "archive"; id: number }
  | { kind: "add"; column: Column; title: string }
  | { kind: "toggle"; cardId: number; itemId: number; done: boolean }
  | { kind: "addItem"; cardId: number; text: string }
  | { kind: "restore"; id: number };

/** A write the user made and that is still in the air. */
export type Pending = { opId: string; write: Write };

/** Sent to the parent when a write has been answered: `id` is the server's id for adds. */
export type WriteSettled =
  | { type: "WRITE_SETTLED"; opId: string; ok: true; id: number }
  | { type: "WRITE_SETTLED"; opId: string; ok: false; message: string };

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

let opSeq = 0;
/** A fresh id for one write, so its child actor and its pending entry can find each other. */
export const nextOpId = (): string => `op${++opSeq}`;

async function runWrite(w: Write): Promise<number> {
  switch (w.kind) {
    case "move":
      await api.moveCard(w.id, w.column, w.index);
      return w.id;
    case "rename":
      await api.renameCard(w.id, w.title);
      return w.id;
    case "archive":
      await api.archiveCard(w.id);
      return w.id;
    case "add":
      return (await api.addCard(w.column, w.title)).id;
    case "toggle":
      await api.toggleItem(w.cardId, w.itemId, w.done);
      return w.itemId;
    case "addItem":
      return (await api.addItem(w.cardId, w.text)).id;
    case "restore":
      await api.restoreCard(w.id);
      return w.id;
  }
}

const writeRequest = fromPromise<number, Write>(({ input }) => runWrite(input));

/**
 * One write in flight. It is spawned per write by the page machine, runs the request, and reports
 * back to its parent with WRITE_SETTLED, whatever the server answers.
 */
export const writeOp = setup({
  types: {
    input: {} as { opId: string; write: Write },
    context: {} as { opId: string; write: Write },
  },
  actors: { writeRequest },
}).createMachine({
  context: ({ input }) => ({ opId: input.opId, write: input.write }),
  initial: "sending",
  states: {
    sending: {
      invoke: {
        src: "writeRequest",
        input: ({ context }) => context.write,
        onDone: {
          target: "settled",
          actions: sendParent(({ context, event }): WriteSettled => ({
            type: "WRITE_SETTLED",
            opId: context.opId,
            ok: true,
            id: event.output,
          })),
        },
        onError: {
          target: "settled",
          actions: sendParent(({ context, event }): WriteSettled => ({
            type: "WRITE_SETTLED",
            opId: context.opId,
            ok: false,
            message: messageOf(event.error),
          })),
        },
      },
    },
    settled: { type: "final" },
  },
});
