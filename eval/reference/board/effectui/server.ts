// The server's data as queries, one entry per thing the API fetches. Writes live with the page that issues them.
import { Effect, Option, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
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

// What the board shows of one column: loading, its cards, or why it failed.
export const ColumnState = Schema.Union([
  Schema.TaggedStruct("Loading", {}),
  Schema.TaggedStruct("Loaded", { rows: Schema.Array(Card) }),
  Schema.TaggedStruct("Failed", { message: Schema.String })
])
export type ColumnState = typeof ColumnState.Type
export const Board = Schema.Struct({ todo: ColumnState, doing: ColumnState, done: ColumnState })
export type Board = typeof Board.Type

const stateOf = (r: AsyncResult.AsyncResult<ReadonlyArray<Card>, string>): ColumnState =>
  AsyncResult.match(r, {
    onInitial: () => ({ _tag: "Loading" as const }),
    onSuccess: ({ value }) => ({ _tag: "Loaded" as const, rows: value }),
    // asked again after failing, it stays failed here: the page shows it loading from the column's own entry
    onFailure: (f) => ({ _tag: "Failed" as const, message: Option.getOrElse(AsyncResult.error(f), () => "failed") })
  })

// The board as ONE entry over the three columns, so the writes lay their guesses over one value and a guess gives way
// to the server's answers all at once. Each column loads on its own (a column shows as soon as it answers), but once
// shown, a column asked again keeps its cards, and the board takes the new answers only when every column asked again
// has answered: a card a write moved is never in two columns, or in none, while one column is back and another isn't.
export class GetBoard extends Query.StreamService<GetBoard>()("board/GetBoard", {
  success: Board
}) {
  static readonly layer = this.toLayer(() =>
    Stream.mergeAll(
      COLUMNS.map((column) => GetCards.changes({ column }).pipe(Stream.map((r) => [column, r] as const))),
      { concurrency: "unbounded" }
    ).pipe(
      Stream.mapAccum(
        () => ({
          cols: { todo: AsyncResult.initial(), doing: AsyncResult.initial(), done: AsyncResult.initial() } as Record<
            Column,
            AsyncResult.AsyncResult<ReadonlyArray<Card>, string>
          >,
          last: ""
        }),
        ({ cols, last }, [column, r]) => {
          const next = { ...cols, [column]: r }
          const asking = COLUMNS.some((c) => AsyncResult.isSuccess(next[c]) && next[c].waiting)
          const board: Board = { todo: stateOf(next.todo), doing: stateOf(next.doing), done: stateOf(next.done) }
          // Every element confirms the writes' guesses, so send one only when the board changed and no shown column
          // is out being asked again.
          const key = JSON.stringify(board)
          return asking || key === last ? [{ cols: next, last }, []] as const : [{ cols: next, last: key }, [board]] as const
        }
      )
    )
  )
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
