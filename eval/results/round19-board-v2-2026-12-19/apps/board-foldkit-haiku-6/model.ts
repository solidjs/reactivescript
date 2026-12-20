import { Schema } from 'effect'
import { defineTaggedUnion } from 'foldkit/schema'

import { ArchivedCard, Card, ChecklistItem, Column } from './domain'

export const Load = defineTaggedUnion({
  Loading: {},
  Failed: { error: Schema.String },
  Loaded: {},
})
export type Load = typeof Load.Type

export const ColumnModel = Schema.Struct({
  column: Column,
  load: Load,
  cards: Schema.Array(Card),
})
export type ColumnModel = typeof ColumnModel.Type

export const Checklist = defineTaggedUnion({
  NotSelected: {},
  Loading: {},
  Failed: { error: Schema.String },
  Loaded: { items: Schema.Array(ChecklistItem) },
})
export type Checklist = typeof Checklist.Type

export const Board = Schema.Struct({
  columns: Schema.Array(ColumnModel),
  newCardTitle: Schema.String,
  maybeAddError: Schema.Option(Schema.String),
  maybeMoveError: Schema.Option(Schema.String),
  maybeArchiveError: Schema.Option(Schema.String),
  maybeSelectedKey: Schema.Option(Schema.Number),
  renameDraft: Schema.String,
  maybeRenameError: Schema.Option(Schema.String),
  checklist: Checklist,
  itemDraft: Schema.String,
  maybeItemError: Schema.Option(Schema.String),
  nextKey: Schema.Number,
})
export type Board = typeof Board.Type

export const ArchiveLoad = defineTaggedUnion({
  Loading: {},
  Failed: { error: Schema.String },
  Loaded: { cards: Schema.Array(ArchivedCard) },
})
export type ArchiveLoad = typeof ArchiveLoad.Type

export const Archive = Schema.Struct({
  load: ArchiveLoad,
  maybeRestoreError: Schema.Option(Schema.String),
})
export type Archive = typeof Archive.Type

export const Page = defineTaggedUnion({
  BoardPage: { board: Board },
  ArchivePage: { archive: Archive },
})
export type Page = typeof Page.Type

export const Model = Schema.Struct({
  visit: Schema.Number,
  page: Page,
})
export type Model = typeof Model.Type
