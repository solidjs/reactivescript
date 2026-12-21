// The board page's writes. Each one lays its guess over the server's answers (`optimistic`), live from the click
// until the server answers, and its patches invalidate what they touch however the run ends: accepted or declined,
// the page asks the server again, since only its answer shows what changed (another user, the Doing limit).
// A decline is the body's typed failure, so the guess drops at once; an accepted guess stays until the answers it
// invalidated come back. The page maps both outcomes to its messages where it issues the write (`Command.match`).
import { Effect, Schema } from "effect"
import { Command } from "effect/ui"
import * as api from "./api.js"
import { call, Card, Column, GetArchived, GetCards, GetChecklist, type Item } from "./server.ts"

/** the column with `card` at `index` (taken out of wherever it was in it first) */
const place = (card: Card, index: number) => (rows: ReadonlyArray<Card>): ReadonlyArray<Card> => {
  const shown = rows.find((r) => r.id === card.id) ?? card
  const rest = rows.filter((r) => r.id !== card.id)
  return [...rest.slice(0, index), shown, ...rest.slice(index)]
}
const without = (id: number) => (rows: ReadonlyArray<Card>): ReadonlyArray<Card> => rows.filter((r) => r.id !== id)
const mapCard = (id: number, f: (card: Card) => Card) => (rows: ReadonlyArray<Card>): ReadonlyArray<Card> =>
  rows.map((r) => (r.id === id ? f(r) : r))

export class MoveCard extends Command.Service<MoveCard>()("board/MoveCard", {
  args: { card: Card, to: Column, index: Schema.Number },
  error: Schema.String,
  // over every column: wherever an answer has the card, it shows only where this move put it
  optimistic: ({ card, to, index }) => [
    GetCards.patchAll((rows, { column }) => (column === to ? place(card, index)(rows) : without(card.id)(rows)))
  ]
}) {
  static readonly layer = this.toLayer(({ card, to, index }) =>
    call(() => api.moveCard(card.id, to, index))
  )
}

export class AddCard extends Command.Service<AddCard>()("board/AddCard", {
  args: { stand: Schema.Number, title: Schema.String },
  error: Schema.String,
  optimistic: ({ stand, title }) => [
    GetCards.patch({ column: "todo" }, (rows) => [...rows, { id: stand, title, done: 0, total: 0, adding: true }])
  ]
}) {
  static readonly layer = this.toLayer(({ title }) =>
    call(() => api.addCard("todo", title))
  )
}

export class RenameCard extends Command.Service<RenameCard>()("board/RenameCard", {
  args: { id: Schema.Number, title: Schema.String },
  error: Schema.String,
  optimistic: ({ id, title }) => [GetCards.patchAll(mapCard(id, (c) => ({ ...c, title })))]
}) {
  static readonly layer = this.toLayer(({ id, title }) =>
    call(() => api.renameCard(id, title))
  )
}

export class ArchiveCard extends Command.Service<ArchiveCard>()("board/ArchiveCard", {
  args: { id: Schema.Number },
  error: Schema.String,
  invalidates: () => [GetArchived],
  optimistic: ({ id }) => [GetCards.patchAll(without(id))]
}) {
  static readonly layer = this.toLayer(({ id }) =>
    call(() => api.archiveCard(id))
  )
}

export class ToggleItem extends Command.Service<ToggleItem>()("board/ToggleItem", {
  args: { cardId: Schema.Number, itemId: Schema.Number, done: Schema.Boolean },
  error: Schema.String,
  optimistic: ({ cardId, itemId, done }) => [
    GetChecklist.patch({ id: cardId }, (items) => items.map((i) => (i.id === itemId ? { ...i, done } : i))),
    GetCards.patchAll(mapCard(cardId, (c) => ({ ...c, done: c.done + (done ? 1 : -1) })))
  ]
}) {
  static readonly layer = this.toLayer(({ cardId, itemId, done }) =>
    call(() => api.toggleItem(cardId, itemId, done))
  )
}

export class AddItem extends Command.Service<AddItem>()("board/AddItem", {
  args: { cardId: Schema.Number, stand: Schema.Number, text: Schema.String },
  error: Schema.String,
  optimistic: ({ cardId, stand, text }) => [
    GetChecklist.patch({ id: cardId }, (items): ReadonlyArray<Item> => [...items, { id: stand, text, done: false, adding: true }]),
    GetCards.patchAll(mapCard(cardId, (c) => ({ ...c, total: c.total + 1 })))
  ]
}) {
  static readonly layer = this.toLayer(({ cardId, text }) =>
    call(() => api.addItem(cardId, text))
  )
}

/** asks a column again after its load failed */
export class RetryColumn extends Command.Service<RetryColumn>()("board/RetryColumn", {
  args: { column: Column },
  invalidates: ({ column }) => [GetCards.entry({ column })]
}) {
  static readonly layer = this.toLayer(() => Effect.void)
}
