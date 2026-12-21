// The board page's writes. Each one lays its guess over the board (`optimistic`), live from the click until the server
// answers, and asks again the columns it touched however the run ends (`invalidates`): accepted or declined, only the
// server's answer shows what changed (another user, the Doing limit).
// A decline is the body's typed failure, so the guess drops at once; an accepted guess stays until the board takes the
// answers it asked for. The page maps both outcomes to its messages where it issues the write (`Command.match`).
import { Effect, Schema } from "effect"
import { Command } from "effect/ui"
import * as api from "./api.js"
import { type Board, call, Card, Column, COLUMNS, GetArchived, GetBoard, GetCards, GetChecklist, type Item } from "./server.ts"

/** a guess over the board: `f` applied to every column that shows its cards */
const onBoard = (f: (rows: ReadonlyArray<Card>, column: Column) => ReadonlyArray<Card>) =>
  GetBoard.patch({}, (board) => {
    const next: Record<Column, Board[Column]> = { ...board }
    for (const c of COLUMNS) {
      const s = board[c]
      if (s._tag === "Loaded") next[c] = { _tag: "Loaded", rows: f(s.rows, c) }
    }
    return next
  })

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
  invalidates: () => [GetCards],
  optimistic: ({ card, to, index }) => [
    // the card as the board shows it now (another write's answer may have changed its count or title), else as clicked
    GetBoard.patch({}, (board) => {
      const now = COLUMNS.flatMap((c) => { const s = board[c]; return s._tag === "Loaded" ? s.rows : [] }).find((r) => r.id === card.id)
      const next: Record<Column, Board[Column]> = { ...board }
      for (const c of COLUMNS) {
        const s = board[c]
        if (s._tag === "Loaded") next[c] = { _tag: "Loaded", rows: c === to ? place(now ?? card, index)(s.rows) : without(card.id)(s.rows) }
      }
      return next
    })
  ]
}) {
  static readonly layer = this.toLayer(({ card, to, index }) =>
    call(() => api.moveCard(card.id, to, index))
  )
}

export class AddCard extends Command.Service<AddCard>()("board/AddCard", {
  args: { stand: Schema.Number, title: Schema.String },
  error: Schema.String,
  invalidates: () => [GetCards.entry({ column: "todo" })],
  optimistic: ({ stand, title }) => [
    onBoard((rows, column) => (column === "todo" ? [...rows, { id: stand, title, done: 0, total: 0, adding: true }] : rows))
  ]
}) {
  static readonly layer = this.toLayer(({ title }) =>
    call(() => api.addCard("todo", title))
  )
}

export class RenameCard extends Command.Service<RenameCard>()("board/RenameCard", {
  args: { id: Schema.Number, title: Schema.String },
  error: Schema.String,
  invalidates: () => [GetCards],
  optimistic: ({ id, title }) => [onBoard(mapCard(id, (c) => ({ ...c, title })))]
}) {
  static readonly layer = this.toLayer(({ id, title }) =>
    call(() => api.renameCard(id, title))
  )
}

export class ArchiveCard extends Command.Service<ArchiveCard>()("board/ArchiveCard", {
  args: { id: Schema.Number },
  error: Schema.String,
  invalidates: () => [GetArchived, GetCards],
  optimistic: ({ id }) => [onBoard(without(id))]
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
    onBoard(mapCard(cardId, (c) => ({ ...c, done: c.done + (done ? 1 : -1) })))
  ],
  invalidates: () => [GetCards]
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
    onBoard(mapCard(cardId, (c) => ({ ...c, total: c.total + 1 })))
  ],
  invalidates: () => [GetCards]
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
