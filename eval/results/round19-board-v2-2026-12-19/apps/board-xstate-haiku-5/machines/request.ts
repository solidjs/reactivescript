import { fromPromise, sendParent, setup } from "xstate";

/** the answer to one server request, sent to the machine that started it */
export type Settled = {
  type: "settled";
  req: number;
  ok: boolean;
  value?: unknown;
  error?: string;
};

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Runs one server request as a child actor and reports its answer to the parent as a
 * `settled` event. Each request is its own actor, so answers can come back in any order.
 */
export const requestMachine = setup({
  types: {
    input: {} as { req: number; run: () => Promise<unknown> },
    context: {} as { req: number; run: () => Promise<unknown> },
  },
  actors: {
    call: fromPromise<unknown, { run: () => Promise<unknown> }>(({ input }) => input.run()),
  },
}).createMachine({
  id: "request",
  context: ({ input }) => ({ req: input.req, run: input.run }),
  initial: "running",
  states: {
    running: {
      invoke: {
        src: "call",
        input: ({ context }) => ({ run: context.run }),
        onDone: {
          target: "settled",
          actions: sendParent(({ context, event }): Settled => ({
            type: "settled",
            req: context.req,
            ok: true,
            value: event.output,
          })),
        },
        onError: {
          target: "settled",
          actions: sendParent(({ context, event }): Settled => ({
            type: "settled",
            req: context.req,
            ok: false,
            error: errorMessage(event.error),
          })),
        },
      },
    },
    settled: { type: "final" },
  },
});
