import { fromPromise, sendParent, setup } from "xstate";
import { errorMessage } from "./board/model";

export type WriteDoneEvent<TOp, TResult> = { type: "write.done"; op: TOp; result: TResult };
export type WriteFailedEvent<TOp> = { type: "write.failed"; op: TOp; message: string };

/**
 * A machine for one write to the server: it runs the request and reports the outcome to the actor that spawned it,
 * as `write.done` (with what `perform` resolved to) or `write.failed` (with the error's message). The parent spawns
 * one per write, so writes run side by side, and stopping the parent stops them and drops their answers.
 */
/** wrapped so the machine's input is always an object, whatever the write looks like */
type Write<TOp> = { op: TOp };

export function createWriter<TOp, TResult>(perform: (op: TOp) => Promise<TResult>) {
  return setup({
    types: {
      input: {} as Write<TOp>,
      context: {} as Write<TOp>,
    },
    actors: {
      perform: fromPromise<unknown, Write<TOp>>(({ input }) => perform(input.op)),
    },
  }).createMachine({
    id: "writer",
    context: ({ input }) => input,
    initial: "sending",
    states: {
      sending: {
        invoke: {
          src: "perform",
          input: ({ context }) => context,
          onDone: {
            target: "settled",
            actions: sendParent(({ context, event }) => {
              const done: WriteDoneEvent<TOp, TResult> = { type: "write.done", op: context.op, result: event.output as TResult };
              return done;
            }),
          },
          onError: {
            target: "settled",
            actions: sendParent(({ context, event }) => {
              const failed: WriteFailedEvent<TOp> = { type: "write.failed", op: context.op, message: errorMessage(event.error) };
              return failed;
            }),
          },
        },
      },
      settled: { type: "final" },
    },
  });
}
