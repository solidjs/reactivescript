import { Effect, Predicate } from "effect"

/**
 * Runs a Promise-returning API call. A rejection becomes the message the UI
 * shows, so every failure path carries a readable reason.
 */
export const attempt = <A>(call: () => Promise<A>): Effect.Effect<A, string> =>
  Effect.tryPromise({
    try: call,
    catch: (cause) => (Predicate.isError(cause) ? cause.message : String(cause))
  })

/** A copy of `items` with `item` put back at `index`. */
export const insertAt = <T>(items: ReadonlyArray<T>, index: number, item: T): Array<T> => [
  ...items.slice(0, index),
  item,
  ...items.slice(index)
]
