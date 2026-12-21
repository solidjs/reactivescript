import { Schema } from "effect"

export const COLUMNS = ["todo", "doing", "done"] as const
export const ColumnName = Schema.Literals(COLUMNS)
export type ColumnName = typeof ColumnName.Type

export const COLUMN_LABEL: Readonly<Record<ColumnName, string>> = { todo: "To do", doing: "Doing", done: "Done" }
export const WIP_LIMIT = 3

export const Direction = Schema.Literals(["left", "right", "up", "down"])
export type Direction = typeof Direction.Type

/** a card as the server sends it */
export const ServerCard = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number
})
export type ServerCard = typeof ServerCard.Type

/** a card on the board. `id` is null while its add is in the air; `key` is stable for rendering */
export const BoardCard = Schema.Struct({
  key: Schema.String,
  id: Schema.NullOr(Schema.Number),
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number
})
export type BoardCard = typeof BoardCard.Type

export const ColumnState = Schema.Struct({
  status: Schema.Literals(["loading", "ready", "failed"]),
  error: Schema.NullOr(Schema.String),
  cards: Schema.Array(BoardCard)
})
export type ColumnState = typeof ColumnState.Type

export const Columns = Schema.Struct({
  todo: ColumnState,
  doing: ColumnState,
  done: ColumnState
})
export type Columns = typeof Columns.Type

export const ServerItem = Schema.Struct({
  id: Schema.Number,
  text: Schema.String,
  done: Schema.Boolean
})
export type ServerItem = typeof ServerItem.Type

/** a checklist item; `id` is null while its add is in the air */
export const ChecklistItem = Schema.Struct({
  key: Schema.String,
  id: Schema.NullOr(Schema.Number),
  text: Schema.String,
  done: Schema.Boolean
})
export type ChecklistItem = typeof ChecklistItem.Type

export const Checklist = Schema.Struct({
  status: Schema.Literals(["loading", "ready", "failed"]),
  error: Schema.NullOr(Schema.String),
  items: Schema.Array(ChecklistItem)
})
export type Checklist = typeof Checklist.Type

export const ArchivedCard = Schema.Struct({
  id: Schema.Number,
  title: Schema.String
})
export type ArchivedCard = typeof ArchivedCard.Type

/** the message of any Error, or the string of anything else that was thrown */
export const reasonOf = (error: unknown): string => error instanceof Error ? error.message : String(error)
