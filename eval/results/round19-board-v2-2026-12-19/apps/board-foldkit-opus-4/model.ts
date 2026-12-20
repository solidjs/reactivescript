import { Schema } from 'effect'
import { defineTaggedUnion } from 'foldkit/schema'

import { ArchivedCard, BoardOp, Columns, Item } from './domain'

// CHECKLIST

export const Checklist = defineTaggedUnion({
  ChecklistLoading: { requestId: Schema.Number },
  ChecklistFailed: { error: Schema.String },
  ChecklistLoaded: { items: Schema.Array(Item) },
})
export type Checklist = typeof Checklist.Type

// SELECTION

export const Selection = defineTaggedUnion({
  NothingSelected: {},
  CardSelected: {
    cardId: Schema.Number,
    titleInput: Schema.String,
    itemInput: Schema.String,
    checklist: Checklist,
    maybeRenameError: Schema.Option(Schema.String),
    maybeItemError: Schema.Option(Schema.String),
  },
})
export type Selection = typeof Selection.Type

// BOARD PAGE

export const Board = Schema.Struct({
  pageId: Schema.Number,
  columns: Columns,
  ops: Schema.Array(BoardOp),
  newCardInput: Schema.String,
  maybeMoveError: Schema.Option(Schema.String),
  maybeAddError: Schema.Option(Schema.String),
  maybeArchiveError: Schema.Option(Schema.String),
  selection: Selection,
})
export type Board = typeof Board.Type

// ARCHIVE PAGE

export const ArchiveList = defineTaggedUnion({
  ArchiveLoading: {},
  ArchiveFailed: { error: Schema.String },
  ArchiveLoaded: { cards: Schema.Array(ArchivedCard) },
})
export type ArchiveList = typeof ArchiveList.Type

export const Restore = Schema.Struct({
  opId: Schema.Number,
  cardId: Schema.Number,
})
export type Restore = typeof Restore.Type

export const Archive = Schema.Struct({
  pageId: Schema.Number,
  list: ArchiveList,
  restoring: Schema.Array(Restore),
  maybeRestoreError: Schema.Option(Schema.String),
})
export type Archive = typeof Archive.Type

// MODEL

export const Page = defineTaggedUnion({
  BoardPage: { board: Board },
  ArchivePage: { archive: Archive },
})
export type Page = typeof Page.Type

export const Model = Schema.Struct({
  page: Page,
  nextId: Schema.Number,
})
export type Model = typeof Model.Type
