// One server request, run as a child actor. It reports back to its parent once, with the answer tagged by `seq`.
import { fromPromise, sendParent, setup } from "xstate";

export type Answer =
  | { type: "answered"; seq: number; ok: true; tag: { orderId: number } | null; value: unknown }
  | { type: "answered"; seq: number; ok: false; tag: { orderId: number } | null; message: string };

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export const requestOp = setup({
  types: {
    input: {} as { seq: number; run: () => Promise<unknown>; tag: { orderId: number } | null },
  },
  actors: {
    call: fromPromise<unknown, { run: () => Promise<unknown> }>(({ input }) => input.run()),
  },
}).createMachine({
  context: ({ input }) => ({ seq: input.seq, run: input.run, tag: input.tag }),
  initial: "sending",
  states: {
    sending: {
      invoke: {
        src: "call",
        input: ({ context }) => ({ run: context.run }),
        onDone: {
          target: "settled",
          actions: sendParent(({ context, event }) => ({
            type: "answered",
            seq: context.seq,
            ok: true,
            tag: context.tag,
            value: event.output,
          })),
        },
        onError: {
          target: "settled",
          actions: sendParent(({ context, event }) => ({
            type: "answered",
            seq: context.seq,
            ok: false,
            tag: context.tag,
            message: messageOf(event.error),
          })),
        },
      },
    },
    settled: { type: "final" },
  },
});
