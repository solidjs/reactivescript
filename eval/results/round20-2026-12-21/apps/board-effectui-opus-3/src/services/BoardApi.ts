import { Context, Data, Effect, Layer } from "effect"
import * as api from "../api.js"

export type Column = api.Column

/** A request the server declined, or one that never reached it. */
export class ApiError extends Data.TaggedError("ApiError")<{ readonly message: string }> {}

const call = <A>(run: () => Promise<A>): Effect.Effect<A, ApiError> =>
  Effect.tryPromise({
    try: run,
    catch: (error) =>
      new ApiError({
        message: error instanceof Error ? error.message : String(error)
      })
  })

/** All of the board's I/O goes through this service. */
export class BoardApi extends Context.Service<BoardApi, {
  fetchCards(column: Column): Effect.Effect<ReadonlyArray<api.Card>, ApiError>
  moveCard(id: number, column: Column, index: number): Effect.Effect<{ id: number; column: string; index: number }, ApiError>
  renameCard(id: number, title: string): Effect.Effect<{ id: number; title: string }, ApiError>
  addCard(column: Column, title: string): Effect.Effect<{ id: number; title: string }, ApiError>
  archiveCard(id: number): Effect.Effect<{ id: number }, ApiError>
  fetchChecklist(id: number): Effect.Effect<ReadonlyArray<api.Item>, ApiError>
  toggleItem(cardId: number, itemId: number, done: boolean): Effect.Effect<{ id: number; done: boolean }, ApiError>
  addItem(cardId: number, text: string): Effect.Effect<api.Item, ApiError>
  fetchArchived(): Effect.Effect<ReadonlyArray<api.Archived>, ApiError>
  restoreCard(id: number): Effect.Effect<{ id: number }, ApiError>
}>()("board/BoardApi") {
  static readonly layer = Layer.succeed(BoardApi, {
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
  })
}
