import { Schema } from 'effect'
import { defineMessageUnion } from 'foldkit/message'

import { ArchivedCard, Card, ColumnId, Item } from './domain'

export const Direction = Schema.Literals(['left', 'right', 'up', 'down'])
export type Direction = typeof Direction.Type

export const Message = defineMessageUnion({
  ClickedBoardTab: {},
  ClickedArchiveTab: {},

  SucceededFetchCards: {
    pageId: Schema.Number,
    column: ColumnId,
    requestId: Schema.Number,
    cards: Schema.Array(Card),
  },
  FailedFetchCards: {
    pageId: Schema.Number,
    column: ColumnId,
    requestId: Schema.Number,
    error: Schema.String,
  },
  ClickedRetryColumn: { column: ColumnId },

  ClickedMoveCard: { cardId: Schema.Number, direction: Direction },
  SucceededMoveCard: {
    pageId: Schema.Number,
    opId: Schema.Number,
    column: Schema.String,
    index: Schema.Number,
  },
  FailedMoveCard: {
    pageId: Schema.Number,
    opId: Schema.Number,
    error: Schema.String,
  },

  UpdatedNewCardInput: { value: Schema.String },
  ClickedAddCard: {},
  SucceededAddCard: {
    pageId: Schema.Number,
    opId: Schema.Number,
    id: Schema.Number,
    title: Schema.String,
  },
  FailedAddCard: {
    pageId: Schema.Number,
    opId: Schema.Number,
    error: Schema.String,
  },

  ClickedCard: { cardId: Schema.Number },

  UpdatedTitleInput: { value: Schema.String },
  ClickedRename: {},
  SucceededRenameCard: {
    pageId: Schema.Number,
    opId: Schema.Number,
    title: Schema.String,
  },
  FailedRenameCard: {
    pageId: Schema.Number,
    opId: Schema.Number,
    error: Schema.String,
  },

  ClickedArchive: {},
  SucceededArchiveCard: { pageId: Schema.Number, opId: Schema.Number },
  FailedArchiveCard: {
    pageId: Schema.Number,
    opId: Schema.Number,
    error: Schema.String,
  },

  SucceededFetchChecklist: {
    pageId: Schema.Number,
    cardId: Schema.Number,
    requestId: Schema.Number,
    items: Schema.Array(Item),
  },
  FailedFetchChecklist: {
    pageId: Schema.Number,
    cardId: Schema.Number,
    requestId: Schema.Number,
    error: Schema.String,
  },

  ClickedToggleItem: { itemId: Schema.Number },
  SucceededToggleItem: {
    pageId: Schema.Number,
    opId: Schema.Number,
    done: Schema.Boolean,
  },
  FailedToggleItem: {
    pageId: Schema.Number,
    opId: Schema.Number,
    error: Schema.String,
  },

  UpdatedItemInput: { value: Schema.String },
  ClickedAddItem: {},
  SucceededAddItem: {
    pageId: Schema.Number,
    opId: Schema.Number,
    item: Item,
  },
  FailedAddItem: {
    pageId: Schema.Number,
    opId: Schema.Number,
    error: Schema.String,
  },

  SucceededFetchArchived: {
    pageId: Schema.Number,
    cards: Schema.Array(ArchivedCard),
  },
  FailedFetchArchived: { pageId: Schema.Number, error: Schema.String },
  ClickedRetryArchive: {},
  ClickedRestore: { cardId: Schema.Number },
  SucceededRestoreCard: { pageId: Schema.Number, opId: Schema.Number },
  FailedRestoreCard: {
    pageId: Schema.Number,
    opId: Schema.Number,
    error: Schema.String,
  },
})
export type Message = typeof Message.Type
