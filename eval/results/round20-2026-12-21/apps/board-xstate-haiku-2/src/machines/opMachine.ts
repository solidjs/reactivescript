import { fromPromise, sendParent, setup } from "xstate";
import { callServer, type Request } from "../server";
import { errorMessage } from "./common";

/**
 * One server request in flight. It is spawned by the machine that made the optimistic change and reports back to
 * it with `opAccepted` or `opDeclined`, so every write is a child actor with its own lifetime.
 */
export type OpInput = { opId: string; request: Request };

export type OpAccepted = { type: "opAccepted"; opId: string; output: unknown };
export type OpDeclined = { type: "opDeclined"; opId: string; message: string };
export type OpEvent = OpAccepted | OpDeclined;

export const opMachine = setup({
  types: {
    input: {} as OpInput,
    context: {} as OpInput,
  },
  actors: {
    call: fromPromise<unknown, Request>(({ input }) => callServer(input)),
  },
}).createMachine({
  id: "op",
  context: ({ input }) => input,
  initial: "running",
  states: {
    running: {
      invoke: {
        src: "call",
        input: ({ context }) => context.request,
        onDone: {
          target: "accepted",
          actions: sendParent(({ context, event }) => ({
            type: "opAccepted",
            opId: context.opId,
            output: event.output,
          }) satisfies OpAccepted),
        },
        onError: {
          target: "declined",
          actions: sendParent(({ context, event }) => ({
            type: "opDeclined",
            opId: context.opId,
            message: errorMessage(event.error),
          }) satisfies OpDeclined),
        },
      },
    },
    accepted: { type: "final" },
    declined: { type: "final" },
  },
});
