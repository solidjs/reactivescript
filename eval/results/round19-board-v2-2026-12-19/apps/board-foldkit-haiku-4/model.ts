import { Schema } from 'effect'
import { defineTaggedUnion } from 'foldkit/schema'

// MODEL

export const Column = Schema.Literals(['todo', 'doing', 'done'])
export type Column = typeof Column.Type

export const COLUMNS: ReadonlyArray<Column> = ['todo', 'doing', 'done']

export const MoveDirection = Schema.Literals(['left', 'right', 'up', 'down'])
export type MoveDirection = typeof MoveDirection.Type

export const Card = Schema.Struct({
  key: Schema.String,
  maybeId: Schema.Option(Schema.Number),
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number,
})
export type Card = typeof Card.Type

export const ColumnLoad = defineTaggedUnion({
  Loading: {},
  Failed: { error: Schema.String },
  Loaded: { cards: Schema.Array(Card) },
})
export type ColumnLoad = typeof ColumnLoad.Type

export const ChecklistItem = Schema.Struct({
  key: Schema.String,
  maybeId: Schema.Option(Schema.Number),
  text: Schema.String,
  done: Schema.Boolean,
})
export type ChecklistItem = typeof ChecklistItem.Type

export const ChecklistLoad = defineTaggedUnion({
  Loading: {},
  Failed: { error: Schema.String },
  Loaded: { items: Schema.Array(ChecklistItem) },
})
export type ChecklistLoad = typeof ChecklistLoad.Type

export const Selection = Schema.Struct({
  cardId: Schema.Number,
  checklist: ChecklistLoad,
  renameInput: Schema.String,
  maybeRenameError: Schema.Option(Schema.String),
  itemInput: Schema.String,
  maybeItemError: Schema.Option(Schema.String),
})
export type Selection = typeof Selection.Type

export const BoardState = Schema.Struct({
  todo: ColumnLoad,
  doing: ColumnLoad,
  done: ColumnLoad,
  newCardTitle: Schema.String,
  maybeAddError: Schema.Option(Schema.String),
  maybeMoveError: Schema.Option(Schema.String),
  maybeArchiveError: Schema.Option(Schema.String),
  maybeSelection: Schema.Option(Selection),
  nextKey: Schema.Number,
})
export type BoardState = typeof BoardState.Type

export const ArchivedRow = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
})
export type ArchivedRow = typeof ArchivedRow.Type

export const ArchiveLoad = defineTaggedUnion({
  Loading: {},
  Failed: { error: Schema.String },
  Loaded: { rows: Schema.Array(ArchivedRow) },
})
export type ArchiveLoad = typeof ArchiveLoad.Type

export const ArchiveState = Schema.Struct({
  archived: ArchiveLoad,
  maybeRestoreError: Schema.Option(Schema.String),
})
export type ArchiveState = typeof ArchiveState.Type

export const Page = defineTaggedUnion({
  Board: BoardState.fields,
  Archive: ArchiveState.fields,
})
export type Page = typeof Page.Type

export const Model = Schema.Struct({
  generation: Schema.Number,
  page: Page,
})
export type Model = typeof Model.Type
