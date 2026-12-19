import { Schema } from 'effect'
import { defineMessageUnion } from 'foldkit/message'

import { ArchivedRow, Card, ChecklistItem, Column, MoveDirection } from './model'

// MESSAGE

export const Message = defineMessageUnion({
  ClickedBoardTab: {},
  ClickedArchiveTab: {},

  ClickedRetryFetchCards: { column: Column },
  SucceededFetchCards: {
    generation: Schema.Number,
    column: Column,
    cards: Schema.Array(Card),
  },
  FailedFetchCards: {
    generation: Schema.Number,
    column: Column,
    error: Schema.String,
  },

  ClickedMoveCard: { key: Schema.String, direction: MoveDirection },
  SucceededMoveCard: { generation: Schema.Number },
  FailedMoveCard: {
    generation: Schema.Number,
    key: Schema.String,
    fromColumn: Column,
    fromIndex: Schema.Number,
    error: Schema.String,
  },

  UpdatedNewCardTitle: { value: Schema.String },
  ClickedAddCard: {},
  SucceededAddCard: {
    generation: Schema.Number,
    key: Schema.String,
    id: Schema.Number,
  },
  FailedAddCard: {
    generation: Schema.Number,
    key: Schema.String,
    error: Schema.String,
  },

  ClickedCard: { key: Schema.String },
  SucceededFetchChecklist: {
    generation: Schema.Number,
    cardId: Schema.Number,
    items: Schema.Array(ChecklistItem),
  },
  FailedFetchChecklist: {
    generation: Schema.Number,
    cardId: Schema.Number,
    error: Schema.String,
  },

  UpdatedTitleInput: { value: Schema.String },
  ClickedRename: {},
  SucceededRenameCard: { generation: Schema.Number, cardId: Schema.Number },
  FailedRenameCard: {
    generation: Schema.Number,
    cardId: Schema.Number,
    previousTitle: Schema.String,
    error: Schema.String,
  },

  ClickedArchive: {},
  SucceededArchiveCard: { generation: Schema.Number },
  FailedArchiveCard: {
    generation: Schema.Number,
    card: Card,
    column: Column,
    index: Schema.Number,
    error: Schema.String,
  },

  ClickedToggleItem: { key: Schema.String },
  SucceededToggleItem: { generation: Schema.Number },
  FailedToggleItem: {
    generation: Schema.Number,
    cardId: Schema.Number,
    key: Schema.String,
    done: Schema.Boolean,
    error: Schema.String,
  },

  UpdatedItemInput: { value: Schema.String },
  ClickedAddItem: {},
  SucceededAddItem: {
    generation: Schema.Number,
    cardId: Schema.Number,
    key: Schema.String,
    itemId: Schema.Number,
  },
  FailedAddItem: {
    generation: Schema.Number,
    cardId: Schema.Number,
    key: Schema.String,
    error: Schema.String,
  },

  SucceededFetchArchived: {
    generation: Schema.Number,
    rows: Schema.Array(ArchivedRow),
  },
  FailedFetchArchived: { generation: Schema.Number, error: Schema.String },
  ClickedRestoreCard: { id: Schema.Number },
  SucceededRestoreCard: { generation: Schema.Number },
  FailedRestoreCard: {
    generation: Schema.Number,
    row: ArchivedRow,
    index: Schema.Number,
    error: Schema.String,
  },
})
export type Message = typeof Message.Type
