import { Context, Effect, Layer } from "effect"
import * as api from "../../api.js"
import type { Archived, Card, Column, Item } from "../../domain/Board.ts"

/** Why the server declined, or why the request didn't reach it: the text the page shows. */
export type ApiFailure = string

const reason = (cause: unknown): ApiFailure =>
  cause instanceof Error ? cause.message : typeof cause === "string" ? cause : String(cause)

const call = <A>(f: () => Promise<A>): Effect.Effect<A, ApiFailure> =>
  Effect.tryPromise({ try: f, catch: reason })

// All of the board's I/O goes through this service.
export class Api extends Context.Service<Api, {
  fetchCards(column: Column): Effect.Effect<ReadonlyArray<Card>, ApiFailure>
  moveCard(id: number, column: Column, index: number): Effect.Effect<unknown, ApiFailure>
  renameCard(id: number, title: string): Effect.Effect<unknown, ApiFailure>
  addCard(column: Column, title: string): Effect.Effect<{ readonly id: number; readonly title: string }, ApiFailure>
  archiveCard(id: number): Effect.Effect<unknown, ApiFailure>
  fetchChecklist(id: number): Effect.Effect<ReadonlyArray<Item>, ApiFailure>
  toggleItem(cardId: number, itemId: number, done: boolean): Effect.Effect<unknown, ApiFailure>
  addItem(cardId: number, text: string): Effect.Effect<Item, ApiFailure>
  fetchArchived(): Effect.Effect<ReadonlyArray<Archived>, ApiFailure>
  restoreCard(id: number): Effect.Effect<unknown, ApiFailure>
}>()("board/Api") {
  static readonly layer = Layer.succeed(Api, {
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
