import { Effect, Predicate } from "effect"

/**
 * Runs one call to the backend. A rejection becomes the failure, carrying the
 * message the page shows.
 */
export const call = <A>(run: () => Promise<A>): Effect.Effect<A, string> =>
  Effect.tryPromise({
    try: run,
    catch: (error) => (Predicate.isError(error) ? error.message : String(error))
  })
