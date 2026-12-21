import { Effect, Schema } from "effect"

/** The board's columns, left to right. */
export const columns = ["todo", "doing", "done"] as const
export const Column = Schema.Literals(columns)
export type Column = typeof Column.Type

export const columnLabels: Readonly<Record<Column, string>> = {
  todo: "To do",
  doing: "Doing",
  done: "Done"
}

/** A server call that failed. `reason` is the message the page shows. */
export class WriteError extends Schema.TaggedError<WriteError>()("WriteError", {
  reason: Schema.String
}) {}

/** Runs one call of the backend, turning a rejection into a `WriteError`. */
export const call = <A>(run: () => Promise<A>): Effect.Effect<A, WriteError> =>
  Effect.tryPromise({
    try: run,
    catch: (cause) => new WriteError({ reason: cause instanceof Error ? cause.message : String(cause) })
  })
