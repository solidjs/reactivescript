import { fromCallback, type EventObject } from "xstate";

/** The message to show for a rejected request. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "something went wrong";
}

export type RequestSettled<TResult> =
  | { type: "request.ok"; requestId: number; result: TResult }
  | { type: "request.fail"; requestId: number; message: string };

/**
 * Callback logic for a fire-and-forget server request (a mutation) that runs alongside others: it reports back to
 * its parent with `request.ok` / `request.fail`, tagged with the request's id. Once the actor is stopped (its page
 * was left) a late answer is dropped.
 */
export function fromRequest<TInput extends { requestId: number }, TResult>(
  run: (input: TInput) => Promise<TResult>,
) {
  return fromCallback<EventObject, TInput>(({ input, sendBack }) => {
    let live = true;
    run(input).then(
      result => {
        if (live) sendBack({ type: "request.ok", requestId: input.requestId, result } satisfies RequestSettled<TResult>);
      },
      (error: unknown) => {
        if (live)
          sendBack({
            type: "request.fail",
            requestId: input.requestId,
            message: errorMessage(error),
          } satisfies RequestSettled<TResult>);
      },
    );
    return () => {
      live = false;
    };
  });
}

export const requestActorId = (requestId: number) => `request-${requestId}`;
