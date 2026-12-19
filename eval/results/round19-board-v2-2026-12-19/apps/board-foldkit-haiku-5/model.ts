import { Schema } from 'effect'
import { defineTaggedUnion } from 'foldkit/schema'

// MODEL

export const Column = Schema.Literals(['todo', 'doing', 'done'])
export type Column = typeof Column.Type

export const Direction = Schema.Literals(['left', 'right', 'up', 'down'])
export type Direction = typeof Direction.Type

export const ColumnOrder: ReadonlyArray<Column> = ['todo', 'doing', 'done']

export const columnTitle: Readonly<Record<Column, string>> = {
  todo: 'To do',
  doing: 'Doing',
  done: 'Done',
}

export const DOING_LIMIT = 3

export const CardFields = {
  id: Schema.Number,
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number,
}
export const Card = Schema.Struct(CardFields)
export type Card = typeof Card.Type

export const BoardCard = defineTaggedUnion({
  Saved: CardFields,
  Adding: { localId: Schema.Number, title: Schema.String },
})
export type BoardCard = typeof BoardCard.Type

export const ColumnState = defineTaggedUnion({
  Loading: { requestId: Schema.Number },
  Failed: { requestId: Schema.Number, error: Schema.String },
  Loaded: { cards: Schema.Array(BoardCard) },
})
export type ColumnState = typeof ColumnState.Type

export const ChecklistEntry = Schema.Struct({
  id: Schema.Number,
  text: Schema.String,
  done: Schema.Boolean,
})

export const ChecklistItem = defineTaggedUnion({
  Saved: { id: Schema.Number, text: Schema.String, done: Schema.Boolean },
  Adding: { localId: Schema.Number, text: Schema.String },
})
export type ChecklistItem = typeof ChecklistItem.Type

export const Checklist = defineTaggedUnion({
  Loading: { requestId: Schema.Number },
  Failed: { requestId: Schema.Number, error: Schema.String },
  Loaded: { items: Schema.Array(ChecklistItem) },
})
export type Checklist = typeof Checklist.Type

export const Selection = defineTaggedUnion({
  Unselected: {},
  Selected: {
    cardId: Schema.Number,
    checklist: Checklist,
    renameInput: Schema.String,
    renameError: Schema.Option(Schema.String),
    itemInput: Schema.String,
    itemError: Schema.Option(Schema.String),
  },
})
export type Selection = typeof Selection.Type

export const BoardFields = {
  columns: Schema.Struct({
    todo: ColumnState,
    doing: ColumnState,
    done: ColumnState,
  }),
  newCardTitle: Schema.String,
  addError: Schema.Option(Schema.String),
  moveError: Schema.Option(Schema.String),
  archiveError: Schema.Option(Schema.String),
  selection: Selection,
}
export const Board = Schema.Struct(BoardFields)
export type Board = typeof Board.Type

export const ArchivedCard = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
})
export type ArchivedCard = typeof ArchivedCard.Type

export const ArchivedList = defineTaggedUnion({
  Loading: { requestId: Schema.Number },
  Failed: { requestId: Schema.Number, error: Schema.String },
  Loaded: { cards: Schema.Array(ArchivedCard) },
})
export type ArchivedList = typeof ArchivedList.Type

export const ArchiveFields = {
  archived: ArchivedList,
  restoreError: Schema.Option(Schema.String),
}
export const Archive = Schema.Struct(ArchiveFields)
export type Archive = typeof Archive.Type

export const Page = defineTaggedUnion({
  Board: BoardFields,
  Archive: ArchiveFields,
})
export type Page = typeof Page.Type

export const Model = Schema.Struct({
  sequence: Schema.Number,
  page: Page,
})
export type Model = typeof Model.Type

export const MoveTarget = defineTaggedUnion({
  Hidden: {},
  Blocked: {},
  Allowed: { column: Column, index: Schema.Number },
})
export type MoveTarget = typeof MoveTarget.Type
