import { fromPromise, sendParent, setup, type EventObject } from "xstate";

/** The message of a rejection, for showing to the user. */
export function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : String(error);
}

/**
 * A one-shot child machine that performs one server request and reports its outcome to its parent as an event.
 * `perform` never rejects: it turns both answers and declines into the parent's own events. When the parent stops
 * (its page is left), the child stops with it and its late answer is dropped.
 */
export function createRequestMachine<Req>(perform: (req: Req) => Promise<EventObject>) {
  return setup({
    types: {
      // Typed loosely here (XState's inference does not see through a generic input); `perform` restores the type.
      input: {} as unknown,
      context: {} as { req: unknown },
    },
    actors: {
      perform: fromPromise<EventObject, unknown>(({ input }) => perform(input as Req)),
    },
  }).createMachine({
    id: "request",
    context: ({ input }) => ({ req: input }),
    initial: "inFlight",
    states: {
      inFlight: {
        invoke: {
          src: "perform",
          input: ({ context }: { context: { req: unknown } }) => context.req,
          onDone: {
            target: "settled",
            actions: sendParent(({ event }) => event.output),
          },
          onError: { target: "settled" },
        },
      },
      settled: { type: "final" },
    },
  });
}
