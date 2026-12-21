import { Context, Effect, Layer, Schema } from "effect"
import * as api from "./api.js"

export const ColumnName = Schema.Literals(["todo", "doing", "done"])
export type ColumnName = typeof ColumnName.Type

export const CardData = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number
})
export type CardData = typeof CardData.Type

export const ItemData = Schema.Struct({
  id: Schema.Number,
  text: Schema.String,
  done: Schema.Boolean
})
export type ItemData = typeof ItemData.Type

export const ArchivedData = Schema.Struct({
  id: Schema.Number,
  title: Schema.String
})
export type ArchivedData = typeof ArchivedData.Type

// The server's failures are `Error`s; the pages show their message.
const attempt = <A>(run: () => Promise<A>): Effect.Effect<A, string> =>
  Effect.tryPromise({
    try: run,
    catch: (cause) => (cause instanceof Error ? cause.message : String(cause))
  })

/** The board's I/O. Commands capture it, so the pages name no transport. */
export class BoardApi extends Context.Service<BoardApi, {
  readonly fetchCards: (column: ColumnName) => Effect.Effect<ReadonlyArray<CardData>, string>
  readonly moveCard: (id: number, column: ColumnName, index: number) => Effect.Effect<void, string>
  readonly renameCard: (id: number, title: string) => Effect.Effect<void, string>
  readonly addCard: (column: ColumnName, title: string) => Effect.Effect<{ readonly id: number }, string>
  readonly archiveCard: (id: number) => Effect.Effect<void, string>
  readonly fetchChecklist: (cardId: number) => Effect.Effect<ReadonlyArray<ItemData>, string>
  readonly toggleItem: (cardId: number, itemId: number, done: boolean) => Effect.Effect<void, string>
  readonly addItem: (cardId: number, text: string) => Effect.Effect<{ readonly id: number }, string>
  readonly fetchArchived: () => Effect.Effect<ReadonlyArray<ArchivedData>, string>
  readonly restoreCard: (id: number) => Effect.Effect<void, string>
}>()("sprint/BoardApi") {
  static readonly layer = Layer.succeed(BoardApi, BoardApi.of({
    fetchCards: (column) => attempt(() => api.fetchCards(column)),
    moveCard: (id, column, index) => Effect.asVoid(attempt(() => api.moveCard(id, column, index))),
    renameCard: (id, title) => Effect.asVoid(attempt(() => api.renameCard(id, title))),
    addCard: (column, title) => attempt(() => api.addCard(column, title)),
    archiveCard: (id) => Effect.asVoid(attempt(() => api.archiveCard(id))),
    fetchChecklist: (cardId) => attempt(() => api.fetchChecklist(cardId)),
    toggleItem: (cardId, itemId, done) => Effect.asVoid(attempt(() => api.toggleItem(cardId, itemId, done))),
    addItem: (cardId, text) => attempt(() => api.addItem(cardId, text)),
    fetchArchived: () => attempt(() => api.fetchArchived()),
    restoreCard: (id) => Effect.asVoid(attempt(() => api.restoreCard(id)))
  }))
}
