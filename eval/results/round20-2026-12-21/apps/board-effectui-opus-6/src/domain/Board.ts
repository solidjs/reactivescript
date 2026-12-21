import { Schema } from "effect"

export const Column = Schema.Literals(["todo", "doing", "done"])
export type Column = typeof Column.Type

export const columns: ReadonlyArray<Column> = ["todo", "doing", "done"]

export const columnName = (column: Column): string =>
  column === "todo" ? "To do" : column === "doing" ? "Doing" : "Done"

/** Doing holds at most this many cards. */
export const doingLimit = 3

export const Card = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number
})
export type Card = typeof Card.Type

export const Item = Schema.Struct({
  id: Schema.Number,
  text: Schema.String,
  done: Schema.Boolean
})
export type Item = typeof Item.Type

export const Archived = Schema.Struct({
  id: Schema.Number,
  title: Schema.String
})
export type Archived = typeof Archived.Type

/** The server declined, or the request didn't reach it. */
export class ApiError extends Schema.TaggedError<ApiError>()("ApiError", {
  message: Schema.String
}) {}
