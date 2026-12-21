import { fromCallback, type EventObject } from "xstate";

/** What a server request was for. The machine that started it reads this when it settles. */
export type Tag =
  | { kind: "column"; column: "todo" | "doing" | "done"; startedAt: number }
  | { kind: "checklist"; cardId: number; startedAt: number }
  | { kind: "move" | "add" | "rename" | "archive" | "toggle" | "addItem" | "restore"; key: number }
  | { kind: "archived"; startedAt: number };

export type Settled = {
  type: "settled";
  reqId: string;
  tag: Tag;
  ok: boolean;
  value: unknown;
  message: string;
};

export type RequestInput = { reqId: string; tag: Tag; run: () => Promise<unknown> };

/**
 * One server request as an actor: it runs the call and reports the answer to its parent
 * as a `settled` event. The parent stops it once it has the answer.
 */
export const request = fromCallback<EventObject, RequestInput>(({ input, sendBack }) => {
  input.run().then(
    (value) => sendBack({ type: "settled", reqId: input.reqId, tag: input.tag, ok: true, value, message: "" } satisfies Settled),
    (error: unknown) =>
      sendBack({
        type: "settled",
        reqId: input.reqId,
        tag: input.tag,
        ok: false,
        value: undefined,
        message: error instanceof Error ? error.message : String(error),
      } satisfies Settled),
  );
});
