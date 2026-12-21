import { fromPromise, sendParent, setup } from "xstate";

/** The message of a rejection, whatever was thrown. */
export function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "request failed";
}

export type RequestInput = { opId: number; send: () => Promise<unknown> };

/** Events a request actor reports to its parent. */
export type RequestEvent =
  | { type: "request.ok"; opId: number; output: unknown }
  | { type: "request.failed"; opId: number; message: string };

/**
 * One write to the server, spawned by a page machine. It reports its outcome to the parent and ends.
 * Spawned children stop with their parent, so a page that is left never hears late answers.
 */
export const requestMachine = setup({
  types: {
    input: {} as RequestInput,
    context: {} as RequestInput,
  },
  actors: {
    send: fromPromise<unknown, RequestInput>(({ input }) => input.send()),
  },
}).createMachine({
  id: "request",
  context: ({ input }) => input,
  initial: "sending",
  states: {
    sending: {
      invoke: {
        src: "send",
        input: ({ context }) => context,
        onDone: {
          target: "finished",
          actions: sendParent(({ context, event }): RequestEvent => ({ type: "request.ok", opId: context.opId, output: event.output })),
        },
        onError: {
          target: "finished",
          actions: sendParent(({ context, event }): RequestEvent => ({ type: "request.failed", opId: context.opId, message: messageOf(event.error) })),
        },
      },
    },
    finished: { type: "final" },
  },
});
