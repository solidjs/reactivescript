import { Context, Effect, Layer, Schema } from "effect"
import * as api from "./api.js"

export const Column = Schema.Literals(["todo", "doing", "done"])
export type Column = typeof Column.Type
export const COLUMNS: ReadonlyArray<Column> = ["todo", "doing", "done"]
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" }
export const isColumn = (u: unknown): u is Column => u === "todo" || u === "doing" || u === "done"

export const Card = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number
})
export type Card = typeof Card.Type

export const Item = Schema.Struct({ id: Schema.Number, text: Schema.String, done: Schema.Boolean })
export type Item = typeof Item.Type

export const Archived = Schema.Struct({ id: Schema.Number, title: Schema.String })
export type Archived = typeof Archived.Type

const call = <A>(f: () => Promise<A>): Effect.Effect<A, string> =>
  Effect.tryPromise({
    try: f,
    catch: (e) => (e instanceof Error ? e.message : String(e))
  })

/** All of the board's I/O goes through this service. */
export class BoardApi extends Context.Service<BoardApi, {
  fetchCards(column: Column): Effect.Effect<ReadonlyArray<Card>, string>
  moveCard(id: number, column: Column, index: number): Effect.Effect<{ id: number; column: string; index: number }, string>
  renameCard(id: number, title: string): Effect.Effect<{ id: number; title: string }, string>
  addCard(column: Column, title: string): Effect.Effect<{ id: number; title: string }, string>
  archiveCard(id: number): Effect.Effect<{ id: number }, string>
  fetchChecklist(id: number): Effect.Effect<ReadonlyArray<Item>, string>
  toggleItem(cardId: number, itemId: number, done: boolean): Effect.Effect<{ id: number; done: boolean }, string>
  addItem(cardId: number, text: string): Effect.Effect<Item, string>
  fetchArchived(): Effect.Effect<ReadonlyArray<Archived>, string>
  restoreCard(id: number): Effect.Effect<{ id: number }, string>
}>()("board/BoardApi") {
  static readonly layer = Layer.sync(BoardApi, () =>
    BoardApi.of({
      fetchCards: (column) => call(() => api.fetchCards(column)),
      moveCard: (id, column, index) => call(() => api.moveCard(id, column, index)),
      renameCard: (id, title) => call(() => api.renameCard(id, title)),
      addCard: (column, title) => call(() => api.addCard(column, title)),
      archiveCard: (id) => call(() => api.archiveCard(id)),
      fetchChecklist: (id) => call(() => api.fetchChecklist(id)),
      toggleItem: (cardId, itemId, done) => call(() => api.toggleItem(cardId, itemId, done)),
      addItem: (cardId, text) => call(() => api.addItem(cardId, text)),
      fetchArchived: () => call(() => api.fetchArchived()),
      restoreCard: (id) => call(() => api.restoreCard(id))
    }))
}
