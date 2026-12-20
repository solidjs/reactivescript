import { Schema } from 'effect'
import { defineTaggedUnion } from 'foldkit/schema'

// MODEL

export const Column = Schema.Literals(['todo', 'doing', 'done'])
export type Column = typeof Column.Type

export const Direction = Schema.Literals(['left', 'right', 'up', 'down'])
export type Direction = typeof Direction.Type

export const ServerCard = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number,
})
export type ServerCard = typeof ServerCard.Type

export const ServerItem = Schema.Struct({
  id: Schema.Number,
  text: Schema.String,
  done: Schema.Boolean,
})
export type ServerItem = typeof ServerItem.Type

export const BoardCard = Schema.Struct({
  key: Schema.String,
  maybeId: Schema.Option(Schema.Number),
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number,
})
export type BoardCard = typeof BoardCard.Type

export const ColumnStatus = defineTaggedUnion({
  Loading: {},
  Failed: { error: Schema.String },
  Loaded: {},
})
export type ColumnStatus = typeof ColumnStatus.Type

export const ColumnSlot = Schema.Struct({
  name: Column,
  status: ColumnStatus,
  cards: Schema.Array(BoardCard),
})
export type ColumnSlot = typeof ColumnSlot.Type

export const ChecklistItem = Schema.Struct({
  key: Schema.String,
  maybeId: Schema.Option(Schema.Number),
  text: Schema.String,
  done: Schema.Boolean,
})
export type ChecklistItem = typeof ChecklistItem.Type

export const ChecklistStatus = defineTaggedUnion({
  Loading: {},
  Failed: { error: Schema.String },
  Loaded: { items: Schema.Array(ChecklistItem) },
})
export type ChecklistStatus = typeof ChecklistStatus.Type

export const Detail = Schema.Struct({
  maybeSelectedId: Schema.Option(Schema.Number),
  checklist: ChecklistStatus,
  titleInput: Schema.String,
  itemInput: Schema.String,
  maybeRenameError: Schema.Option(Schema.String),
  maybeItemError: Schema.Option(Schema.String),
})
export type Detail = typeof Detail.Type

export const BoardPage = Schema.Struct({
  session: Schema.Number,
  nextKey: Schema.Number,
  columns: Schema.Array(ColumnSlot),
  newCardInput: Schema.String,
  maybeMoveError: Schema.Option(Schema.String),
  maybeAddError: Schema.Option(Schema.String),
  maybeArchiveError: Schema.Option(Schema.String),
  detail: Detail,
})
export type BoardPage = typeof BoardPage.Type

export const ArchivedCard = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
})
export type ArchivedCard = typeof ArchivedCard.Type

export const ArchiveStatus = defineTaggedUnion({
  Loading: {},
  Failed: { error: Schema.String },
  Loaded: { cards: Schema.Array(ArchivedCard) },
})
export type ArchiveStatus = typeof ArchiveStatus.Type

export const ArchivePage = Schema.Struct({
  session: Schema.Number,
  status: ArchiveStatus,
  maybeRestoreError: Schema.Option(Schema.String),
})
export type ArchivePage = typeof ArchivePage.Type

export const Page = defineTaggedUnion({
  Board: { board: BoardPage },
  Archive: { archive: ArchivePage },
})
export type Page = typeof Page.Type

export const Model = Schema.Struct({
  sequence: Schema.Number,
  page: Page,
})
export type Model = typeof Model.Type
