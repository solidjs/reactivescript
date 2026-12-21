import { Effect } from "effect"

/** The text shown for a backend failure. */
export const reasonOf = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause)

/** A backend call as an Effect that fails with the reason text. */
export const attempt = <A>(call: () => Promise<A>): Effect.Effect<A, string> =>
  Effect.tryPromise({ try: call, catch: reasonOf })
