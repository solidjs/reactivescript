import { Schema } from 'effect'
import { defineTaggedUnion } from 'foldkit/schema'

// MODEL

export const Column = Schema.Literals(['todo', 'doing', 'done'])
export type Column = typeof Column.Type

export const Direction = Schema.Literals(['left', 'right', 'up', 'down'])
export type Direction = typeof Direction.Type

export const CardData = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number,
})
export type CardData = typeof CardData.Type

export const Card = Schema.Struct({
  key: Schema.Number,
  id: Schema.Option(Schema.Number),
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number,
})
export type Card = typeof Card.Type

export const ColumnStatus = defineTaggedUnion({
  Loading: {},
  Failed: { message: Schema.String },
  Loaded: {},
})
export type ColumnStatus = typeof ColumnStatus.Type

export const ColumnBody = Schema.Struct({
  status: ColumnStatus,
  cards: Schema.Array(Card),
})
export type ColumnBody = typeof ColumnBody.Type

export const ItemData = Schema.Struct({
  id: Schema.Number,
  text: Schema.String,
  done: Schema.Boolean,
})
export type ItemData = typeof ItemData.Type

export const ChecklistItem = Schema.Struct({
  key: Schema.Number,
  id: Schema.Option(Schema.Number),
  text: Schema.String,
  done: Schema.Boolean,
})
export type ChecklistItem = typeof ChecklistItem.Type

export const Checklist = defineTaggedUnion({
  Loading: {},
  Failed: { message: Schema.String },
  Loaded: { items: Schema.Array(ChecklistItem) },
})
export type Checklist = typeof Checklist.Type

export const SelectedCard = Schema.Struct({
  cardId: Schema.Number,
  checklist: Checklist,
  renameDraft: Schema.String,
  maybeRenameError: Schema.Option(Schema.String),
  itemDraft: Schema.String,
  maybeItemError: Schema.Option(Schema.String),
})
export type SelectedCard = typeof SelectedCard.Type

export const Selection = defineTaggedUnion({
  NothingSelected: {},
  Selected: SelectedCard.fields,
})
export type Selection = typeof Selection.Type

export const BoardModel = Schema.Struct({
  todo: ColumnBody,
  doing: ColumnBody,
  done: ColumnBody,
  nextKey: Schema.Number,
  draftNewCard: Schema.String,
  maybeAddError: Schema.Option(Schema.String),
  maybeMoveError: Schema.Option(Schema.String),
  maybeArchiveError: Schema.Option(Schema.String),
  selection: Selection,
})
export type BoardModel = typeof BoardModel.Type

export const Archived = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
})
export type Archived = typeof Archived.Type

export const ArchiveList = defineTaggedUnion({
  Loading: {},
  Failed: { message: Schema.String },
  Loaded: { cards: Schema.Array(Archived) },
})
export type ArchiveList = typeof ArchiveList.Type

export const ArchiveModel = Schema.Struct({
  list: ArchiveList,
  maybeRestoreError: Schema.Option(Schema.String),
})
export type ArchiveModel = typeof ArchiveModel.Type

export const Page = defineTaggedUnion({
  BoardPage: { board: BoardModel },
  ArchivePage: { archive: ArchiveModel },
})
export type Page = typeof Page.Type

export const Model = Schema.Struct({ page: Page })
export type Model = typeof Model.Type
