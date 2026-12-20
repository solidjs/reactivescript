import { fromCallback, type EventObject } from "xstate";

export type WriteOk = { type: "write.ok"; opId: number; result: unknown };
export type WriteFail = { type: "write.fail"; opId: number; message: string };

export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * One write to the server, spawned per write so several can be in the air at once. It reports back to
 * its parent with `write.ok` / `write.fail`; once stopped (the page was left) it reports nothing.
 */
export const writeRequest = fromCallback<EventObject, { opId: number; run: () => Promise<unknown> }>(({ input, sendBack }) => {
  let live = true;
  input.run().then(
    result => {
      if (live) sendBack({ type: "write.ok", opId: input.opId, result } satisfies WriteOk);
    },
    (error: unknown) => {
      if (live) sendBack({ type: "write.fail", opId: input.opId, message: errorMessage(error) } satisfies WriteFail);
    },
  );
  return () => {
    live = false;
  };
});
