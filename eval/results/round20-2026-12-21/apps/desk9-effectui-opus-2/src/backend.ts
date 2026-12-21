import { Effect } from "effect"

/** The message of a rejected backend call. */
export const errorMessage = (e: unknown): string =>
  e instanceof Error ? e.message : typeof e === "string" ? e : String(e)

/**
 * Calls the backend: a rejected promise fails with its message. Interrupting
 * the fiber (a newer load, or the page going away) drops the answer.
 */
export const call = <A>(f: () => Promise<A>): Effect.Effect<A, string> =>
  Effect.tryPromise({ try: f, catch: errorMessage })
