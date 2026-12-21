import { fromPromise, sendParent, setup } from "xstate";

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/**
 * A one-shot server request, spawned by a page machine for each optimistic change.
 * It reports back to its parent with `mutation.done` or `mutation.failed`, carrying
 * the request it ran, so several requests can be in flight at once and each one is
 * settled on its own (a newer request never cancels an older one on the server).
 */
export function createMutationMachine<TInput, TOutput>(run: (input: TInput) => Promise<TOutput>) {
  return setup({
    types: {
      input: {} as unknown,
      context: {} as { request: unknown },
    },
    actors: {
      run: fromPromise<unknown, unknown>(({ input }) => run(input as TInput)),
    },
  }).createMachine({
    id: "mutation",
    context: ({ input }) => ({ request: input }),
    initial: "running",
    states: {
      running: {
        invoke: {
          src: "run",
          input: ({ context }: { context: { request: unknown } }) => context.request,
          onDone: {
            target: "settled",
            actions: sendParent(({ context, event }) => ({
              type: "mutation.done",
              request: context.request as TInput,
              output: event.output as TOutput,
            })),
          },
          onError: {
            target: "settled",
            actions: sendParent(({ context, event }) => ({
              type: "mutation.failed",
              request: context.request as TInput,
              message: errorMessage(event.error),
            })),
          },
        },
      },
      settled: { type: "final" },
    },
  });
}

export type MutationEvent<TInput, TOutput> =
  | { type: "mutation.done"; request: TInput; output: TOutput }
  | { type: "mutation.failed"; request: TInput; message: string };
