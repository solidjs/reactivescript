import { fromPromise } from "xstate";

/**
 * The outcome of one server request. The request actor never rejects: a declined request still
 * finishes, and its outcome carries the meta the machine gave it, so the machine can settle it.
 */
export type Outcome<M> = { meta: M; ok: true; value: unknown } | { meta: M; ok: false; error: string };

/** One server request as a promise actor. */
export const request = fromPromise<Outcome<unknown>, { meta: unknown; call: () => Promise<unknown> }>(
  async ({ input }) => {
    try {
      return { meta: input.meta, ok: true, value: await input.call() };
    } catch (error) {
      return { meta: input.meta, ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  },
);

let requestCount = 0;
/** A fresh id for a spawned request actor. */
export const nextRequestId = (): string => `request-${++requestCount}`;

/** The outcome a settled request actor reports (its `xstate.done.actor.<id>` event). */
export function outcomeOf<M>(event: { type: string }): Outcome<M> {
  return (event as unknown as { output: Outcome<M> }).output;
}
