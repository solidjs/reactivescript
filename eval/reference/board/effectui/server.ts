// The server's data as queries, one entry per thing the API fetches. Writes live with the page that issues them.
import { Effect, Schema } from "effect"
import { Query } from "effect/ui"
import * as api from "./api.js"

export const Column = Schema.Literals(["todo", "doing", "done"])
export type Column = typeof Column.Type
export const COLUMNS: ReadonlyArray<Column> = ["todo", "doing", "done"]
export const COLUMN_NAME: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" }
/** Doing holds at most this many cards */
export const WIP_LIMIT = 3

// `adding` marks a row this page guessed while its add is out; it has a stand-in id below zero
export const Card = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number,
  adding: Schema.optionalKey(Schema.Boolean)
})
export type Card = typeof Card.Type
export const Item = Schema.Struct({
  id: Schema.Number,
  text: Schema.String,
  done: Schema.Boolean,
  adding: Schema.optionalKey(Schema.Boolean)
})
export type Item = typeof Item.Type
export const Archived = Schema.Struct({ id: Schema.Number, title: Schema.String })
export type Archived = typeof Archived.Type

/** an API call, its rejection as the server's message */
export const call = <A>(f: () => Promise<A>): Effect.Effect<A, string> =>
  Effect.tryPromise({ try: f, catch: (e) => (e instanceof Error ? e.message : String(e)) })

// Each page provides its own cache (`Query.layer()`), made when the page opens, so leaving a page discards what it
// loaded. Within a page an answer stays until a write invalidates it.
export class GetCards extends Query.Service<GetCards>()("board/GetCards", {
  args: { column: Column },
  success: Schema.Array(Card),
  error: Schema.String,
  staleTime: "Infinity"
}) {
  static readonly layer = this.toLayer(({ column }) => call(() => api.fetchCards(column)))
}

export class GetChecklist extends Query.Service<GetChecklist>()("board/GetChecklist", {
  args: { id: Schema.Number },
  success: Schema.Array(Item),
  error: Schema.String,
  staleTime: "Infinity"
}) {
  static readonly layer = this.toLayer(({ id }) => call(() => api.fetchChecklist(id)))
}

export class GetArchived extends Query.Service<GetArchived>()("board/GetArchived", {
  success: Schema.Array(Archived),
  error: Schema.String,
  staleTime: "Infinity"
}) {
  static readonly layer = this.toLayer(() => call(() => api.fetchArchived()))
}
