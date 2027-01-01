import { Effect } from "effect"

/** Calls `src/api.js` and turns both outcomes into a message: an app never has an unhandled rejection. */
export const request = <A, M1, M2>(
  call: () => Promise<A>,
  on: { readonly onSuccess: (value: A) => M1; readonly onFailure: (message: string) => M2 }
): Effect.Effect<M1 | M2> =>
  Effect.tryPromise({
    try: call,
    catch: (cause) => cause instanceof Error ? cause.message : String(cause)
  }).pipe(Effect.match(on))
