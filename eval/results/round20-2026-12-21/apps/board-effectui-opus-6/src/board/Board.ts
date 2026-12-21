import { Context, Effect, Layer } from "effect"
import * as api from "../api.js"
import { ApiError, type Archived, type Card, type Column, type Item } from "../domain/Board.ts"

const call = <A>(run: () => Promise<A>): Effect.Effect<A, ApiError> =>
  Effect.tryPromise({
    try: run,
    catch: (error) =>
      new ApiError({
        message: error instanceof Error ? error.message : String(error)
      })
  })

// All of the board's I/O goes through this service.
export class Board extends Context.Service<Board, {
  fetchCards(column: Column): Effect.Effect<ReadonlyArray<Card>, ApiError>
  moveCard(id: number, column: Column, index: number): Effect.Effect<{ readonly index: number }, ApiError>
  renameCard(id: number, title: string): Effect.Effect<{ readonly title: string }, ApiError>
  addCard(column: Column, title: string): Effect.Effect<{ readonly id: number; readonly title: string }, ApiError>
  archiveCard(id: number): Effect.Effect<unknown, ApiError>
  fetchChecklist(id: number): Effect.Effect<ReadonlyArray<Item>, ApiError>
  toggleItem(cardId: number, itemId: number, done: boolean): Effect.Effect<{ readonly done: boolean }, ApiError>
  addItem(cardId: number, text: string): Effect.Effect<Item, ApiError>
  fetchArchived: Effect.Effect<ReadonlyArray<Archived>, ApiError>
  restoreCard(id: number): Effect.Effect<unknown, ApiError>
}>()("board/Board") {
  static readonly layer = Layer.succeed(
    Board,
    Board.of({
      fetchCards: (column) => call(() => api.fetchCards(column)),
      moveCard: (id, column, index) => call(() => api.moveCard(id, column, index)),
      renameCard: (id, title) => call(() => api.renameCard(id, title)),
      addCard: (column, title) => call(() => api.addCard(column, title)),
      archiveCard: (id) => call(() => api.archiveCard(id)),
      fetchChecklist: (id) => call(() => api.fetchChecklist(id)),
      toggleItem: (cardId, itemId, done) => call(() => api.toggleItem(cardId, itemId, done)),
      addItem: (cardId, text) => call(() => api.addItem(cardId, text)),
      fetchArchived: Effect.suspend(() => call(() => api.fetchArchived())),
      restoreCard: (id) => call(() => api.restoreCard(id))
    })
  )
}
