import { fromPromise } from "xstate";
import * as api from "./api";
import type { Item } from "./api";
import { errorMessage, type Op } from "./model";

export type WriteResult =
  | { kind: "move" }
  | { kind: "add"; id: number; title: string }
  | { kind: "rename"; title: string }
  | { kind: "archive" }
  | { kind: "toggle"; done: boolean }
  | { kind: "addItem"; item: Item };

export type WriteOutcome =
  | { opId: number; ok: true; result: WriteResult }
  | { opId: number; ok: false; message: string };

async function send(op: Op): Promise<WriteResult> {
  switch (op.kind) {
    case "move":
      await api.moveCard(op.id, op.to, op.index);
      return { kind: "move" };
    case "add": {
      const res = await api.addCard("todo", op.title);
      return { kind: "add", id: res.id, title: res.title ?? op.title };
    }
    case "rename": {
      const res = await api.renameCard(op.id, op.title);
      return { kind: "rename", title: res.title ?? op.title };
    }
    case "archive":
      await api.archiveCard(op.id);
      return { kind: "archive" };
    case "toggle": {
      const res = await api.toggleItem(op.cardId, op.itemId, op.done);
      return { kind: "toggle", done: typeof res.done === "boolean" ? res.done : op.done };
    }
    case "addItem": {
      const item = await api.addItem(op.cardId, op.text);
      return { kind: "addItem", item: { id: item.id, text: item.text ?? op.text, done: !!item.done } };
    }
  }
}

/**
 * One write to the server. It always resolves, with the server's answer or its refusal, so the board can settle the
 * pending write it belongs to either way.
 */
export const writeLogic = fromPromise<WriteOutcome, Op>(async ({ input }) => {
  try {
    return { opId: input.opId, ok: true, result: await send(input) };
  } catch (error) {
    return { opId: input.opId, ok: false, message: errorMessage(error) };
  }
});
