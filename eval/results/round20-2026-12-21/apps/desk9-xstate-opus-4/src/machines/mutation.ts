import { fromCallback } from "xstate";

export type MutationInput = { seq: number; run: () => Promise<unknown> };

export type MutationResultEvent =
  | { type: "mutation.done"; seq: number; output: unknown }
  | { type: "mutation.failed"; seq: number; message: string };

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/**
 * Fires one server request and reports its outcome to the parent, tagged with the
 * request's sequence number. Several of these may run at once. When the parent stops
 * (or stops this actor), a late answer is dropped.
 */
export const mutationLogic = fromCallback<{ type: "noop" }, MutationInput>(({ input, sendBack }) => {
  let active = true;
  input.run().then(
    output => {
      if (active) sendBack({ type: "mutation.done", seq: input.seq, output } satisfies MutationResultEvent);
    },
    (error: unknown) => {
      if (active) sendBack({ type: "mutation.failed", seq: input.seq, message: errorMessage(error) } satisfies MutationResultEvent);
    },
  );
  return () => {
    active = false;
  };
});

export const mutationId = (seq: number) => `mutation-${seq}`;
