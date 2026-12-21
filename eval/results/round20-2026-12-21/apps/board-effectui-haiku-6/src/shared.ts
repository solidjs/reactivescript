import { Effect, Schema } from "effect"

/** Loading state of a fetched list. */
export const Status = Schema.Literals(["loading", "loaded", "failed"])
export type Status = typeof Status.Type

/** The text of a rejected API promise. */
export const reasonOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** An API promise as an Effect whose failure is the reason text. */
export const call = <A>(run: () => Promise<A>) => Effect.tryPromise({ try: run, catch: reasonOf })

export const insertAt = <T>(xs: ReadonlyArray<T>, index: number, x: T): Array<T> => {
  const i = Math.max(0, Math.min(index, xs.length))
  return [...xs.slice(0, i), x, ...xs.slice(i)]
}

export const removeAt = <T>(xs: ReadonlyArray<T>, index: number): Array<T> => xs.filter((_, i) => i !== index)
