// The board's backend, wrapped as an Effect service. Every call decodes what the
// server answered, so a malformed answer fails like a declined call instead of
// reaching the Model. A failure carries the message to show.
import { Context, Effect, Layer, Schema } from "effect"
import * as api from "./api.js"

export const Column = Schema.Literals(["todo", "doing", "done"])
export type Column = typeof Column.Type
export const COLUMNS: ReadonlyArray<Column> = ["todo", "doing", "done"]
export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" }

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

const Moved = Schema.Struct({ id: Schema.Number, column: Schema.String, index: Schema.Number })
const Renamed = Schema.Struct({ id: Schema.Number, title: Schema.String })
const WithId = Schema.Struct({ id: Schema.Number })
const Toggled = Schema.Struct({ id: Schema.Number, done: Schema.Boolean })

const messageOf = (error: unknown): string => {
  if (error instanceof Error && error.message !== "") return error.message
  if (typeof error === "string" && error !== "") return error
  return "request failed"
}

const call = <S extends Schema.Top>(schema: S, run: () => Promise<unknown>) =>
  Effect.tryPromise({ try: run, catch: messageOf }).pipe(
    Effect.flatMap((value) =>
      Schema.decodeUnknownEffect(schema)(value).pipe(
        Effect.mapError(() => "unexpected answer from the server")
      )
    )
  ) as Effect.Effect<S["Type"], string>

export interface BoardApiShape {
  readonly fetchCards: (column: Column) => Effect.Effect<ReadonlyArray<Card>, string>
  readonly moveCard: (id: number, column: Column, index: number) => Effect.Effect<typeof Moved.Type, string>
  readonly renameCard: (id: number, title: string) => Effect.Effect<typeof Renamed.Type, string>
  readonly addCard: (column: Column, title: string) => Effect.Effect<typeof Renamed.Type, string>
  readonly archiveCard: (id: number) => Effect.Effect<typeof WithId.Type, string>
  readonly fetchChecklist: (id: number) => Effect.Effect<ReadonlyArray<Item>, string>
  readonly toggleItem: (cardId: number, itemId: number, done: boolean) => Effect.Effect<typeof Toggled.Type, string>
  readonly addItem: (cardId: number, text: string) => Effect.Effect<Item, string>
  readonly fetchArchived: () => Effect.Effect<ReadonlyArray<Archived>, string>
  readonly restoreCard: (id: number) => Effect.Effect<typeof WithId.Type, string>
}

export class BoardApi extends Context.Service<BoardApi, BoardApiShape>()("board/BoardApi") {
  static readonly layer = Layer.succeed(BoardApi, BoardApi.of({
    fetchCards: (column) => call(Schema.Array(Card), () => api.fetchCards(column)),
    moveCard: (id, column, index) => call(Moved, () => api.moveCard(id, column, index)),
    renameCard: (id, title) => call(Renamed, () => api.renameCard(id, title)),
    addCard: (column, title) => call(Renamed, () => api.addCard(column, title)),
    archiveCard: (id) => call(WithId, () => api.archiveCard(id)),
    fetchChecklist: (id) => call(Schema.Array(Item), () => api.fetchChecklist(id)),
    toggleItem: (cardId, itemId, done) => call(Toggled, () => api.toggleItem(cardId, itemId, done)),
    addItem: (cardId, text) => call(Item, () => api.addItem(cardId, text)),
    fetchArchived: () => call(Schema.Array(Archived), () => api.fetchArchived()),
    restoreCard: (id) => call(WithId, () => api.restoreCard(id))
  }))
}
