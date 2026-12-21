import { fromPromise, sendParent, setup } from "xstate";

export type RequestRun = () => Promise<unknown>;

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * One server write, run as its own child actor so that several writes can be
 * in the air at once. It reports back to its parent with the `meta` it was
 * given, so the parent knows what the write was for.
 */
export const requestMachine = setup({
  types: {
    input: {} as { opId: string; meta: unknown; run: RequestRun },
    context: {} as { opId: string; meta: unknown; run: RequestRun },
  },
  actors: {
    call: fromPromise(({ input }: { input: { run: RequestRun } }) => input.run()),
  },
}).createMachine({
  context: ({ input }) => ({ opId: input.opId, meta: input.meta, run: input.run }),
  initial: "sending",
  states: {
    sending: {
      invoke: {
        src: "call",
        input: ({ context }) => ({ run: context.run }),
        onDone: {
          target: "settled",
          actions: sendParent(({ context, event }) => ({
            type: "SETTLED",
            opId: context.opId,
            meta: context.meta,
            result: { ok: true, output: event.output },
          })),
        },
        onError: {
          target: "settled",
          actions: sendParent(({ context, event }) => ({
            type: "SETTLED",
            opId: context.opId,
            meta: context.meta,
            result: { ok: false, message: errorMessage(event.error) },
          })),
        },
      },
    },
    settled: { type: "final" },
  },
});
