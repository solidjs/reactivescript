import { fromPromise, sendParent, setup } from "xstate";
import { errorMessage } from "../format";
import { send, type Answer, type ServerCall } from "../server";

/**
 * One request to the server, spawned by the app for each change. It settles once and reports back to its
 * parent, so requests keep their answers even when the page that asked for them is gone.
 */
export const requestMachine = setup({
  types: {
    input: {} as { id: number; call: ServerCall },
    context: {} as { id: number; call: ServerCall },
  },
  actors: {
    callServer: fromPromise<Answer, ServerCall>(({ input }) => send(input)),
  },
}).createMachine({
  id: "request",
  context: ({ input }) => ({ id: input.id, call: input.call }),
  initial: "sending",
  states: {
    sending: {
      invoke: {
        src: "callServer",
        input: ({ context }) => context.call,
        onDone: {
          target: "settled",
          actions: sendParent(({ context, event }) => ({
            type: "requestAccepted",
            id: context.id,
            call: context.call,
            answer: event.output,
          })),
        },
        onError: {
          target: "settled",
          actions: sendParent(({ context, event }) => ({
            type: "requestDeclined",
            id: context.id,
            call: context.call,
            message: errorMessage(event.error),
          })),
        },
      },
    },
    settled: { type: "final" },
  },
});
