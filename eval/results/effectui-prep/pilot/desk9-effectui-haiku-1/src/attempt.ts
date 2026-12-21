import { Effect } from "effect"

/** How long a backend call may take before the page shows it as failed. */
const timeout = "20 seconds"

/**
 * Runs one backend call. A rejection, or no answer within `timeout`, becomes
 * the text the page shows for it.
 */
export const attempt = <A>(run: () => Promise<A>): Effect.Effect<A, string> =>
  Effect.tryPromise({
    try: run,
    catch: (cause) => (cause instanceof Error ? cause.message : String(cause))
  }).pipe(
    Effect.timeoutOrElse({ duration: timeout, orElse: () => Effect.fail("request timed out") })
  )
