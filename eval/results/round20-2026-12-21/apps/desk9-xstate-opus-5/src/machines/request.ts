import { fromPromise, sendParent, setup } from "xstate";

/** The message of a rejected request, whatever it was rejected with. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

export type RequestInput<A> = { opId: number; args: A };

/**
 * A one-shot request actor for a server mutation. It runs `run(args)` once and reports the outcome to its parent as
 * `<kind>.ok` (with the server's answer) or `<kind>.fail` (with the error's message), then stops. Spawning one per
 * mutation lets several mutations be in flight at once, each reporting under its own `opId`; stopping the parent
 * discards their answers.
 */
export function requestMachine<K extends string, A>(kind: K, run: (args: A) => Promise<unknown>) {
  return setup({
    types: {
      input: {} as RequestInput<unknown>,
      context: {} as RequestInput<unknown>,
    },
    actors: {
      run: fromPromise<unknown, unknown>(({ input }) => run(input as A)),
    },
  }).createMachine({
    id: kind,
    context: ({ input }) => input,
    initial: "running",
    states: {
      running: {
        invoke: {
          src: "run",
          input: ({ context }: { context: RequestInput<unknown> }) => context.args,
          onDone: {
            target: "settled",
            actions: sendParent(({ context, event }) => ({
              type: `${kind}.ok`,
              opId: context.opId,
              args: context.args,
              output: event.output,
            })),
          },
          onError: {
            target: "settled",
            actions: sendParent(({ context, event }) => ({
              type: `${kind}.fail`,
              opId: context.opId,
              args: context.args,
              message: errorMessage(event.error),
            })),
          },
        },
      },
      settled: { type: "final" },
    },
  });
}

export type Ok<K extends string, A, O> = { type: `${K}.ok`; opId: number; args: A; output: O };
export type Fail<K extends string, A> = { type: `${K}.fail`; opId: number; args: A; message: string };
