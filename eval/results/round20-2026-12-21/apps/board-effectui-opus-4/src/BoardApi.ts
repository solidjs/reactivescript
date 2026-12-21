import { Context, Effect, Layer } from "effect"
import * as api from "./api.js"
import type { Archived, Card, Column, Item } from "./api.js"

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : typeof error === "string" ? error : String(error)

const call = <A>(f: () => Promise<A>): Effect.Effect<A, string> =>
  Effect.tryPromise({ try: f, catch: messageOf })

// All of the app's I/O goes through this service. Commands capture it, so
// components require only their Commands.
export class BoardApi extends Context.Service<BoardApi, {
  fetchCards(column: Column): Effect.Effect<ReadonlyArray<Card>, string>
  moveCard(id: number, column: Column, index: number): Effect.Effect<unknown, string>
  renameCard(id: number, title: string): Effect.Effect<{ id: number; title: string }, string>
  addCard(column: Column, title: string): Effect.Effect<{ id: number; title: string }, string>
  archiveCard(id: number): Effect.Effect<unknown, string>
  fetchChecklist(id: number): Effect.Effect<ReadonlyArray<Item>, string>
  toggleItem(cardId: number, itemId: number, done: boolean): Effect.Effect<{ id: number; done: boolean }, string>
  addItem(cardId: number, text: string): Effect.Effect<Item, string>
  fetchArchived(): Effect.Effect<ReadonlyArray<Archived>, string>
  restoreCard(id: number): Effect.Effect<unknown, string>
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
