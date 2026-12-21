import { fromPromise, sendParent, setup } from "xstate";

/** The outcome of one server request, as the parent machine receives it. */
export type Result = { ok: true; output: unknown } | { ok: false; message: string };

export type SettledEvent = { type: "settled"; requestId: number; result: Result };

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * One server request as an actor: it runs the request once and reports the outcome to its parent
 * as a `settled` event. The parent decides what the outcome means (commit, roll back, or show an error).
 */
export const requestMachine = setup({
  types: {
    input: {} as { requestId: number; run: () => Promise<unknown> },
    context: {} as { requestId: number; run: () => Promise<unknown> },
  },
  actors: {
    run: fromPromise<unknown, { run: () => Promise<unknown> }>(({ input }) => input.run()),
  },
}).createMachine({
  context: ({ input }) => input,
  initial: "running",
  states: {
    running: {
      invoke: {
        src: "run",
        input: ({ context }) => ({ run: context.run }),
        onDone: {
          target: "settled",
          actions: sendParent(
            ({ context, event }): SettledEvent => ({
              type: "settled",
              requestId: context.requestId,
              result: { ok: true, output: event.output },
            }),
          ),
        },
        onError: {
          target: "settled",
          actions: sendParent(
            ({ context, event }): SettledEvent => ({
              type: "settled",
              requestId: context.requestId,
              result: { ok: false, message: messageOf(event.error) },
            }),
          ),
        },
      },
    },
    settled: { type: "final" },
  },
});
