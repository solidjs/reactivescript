import { Schema } from 'effect'
import { defineMessageUnion } from 'foldkit/message'

import { ArchivedCard, Card, ChecklistEntry, Column, Direction } from './model'

// MESSAGE

export const Message = defineMessageUnion({
  ClickedBoardTab: {},
  ClickedArchiveTab: {},
  SucceededFetchCards: {
    column: Column,
    requestId: Schema.Number,
    cards: Schema.Array(Card),
  },
  FailedFetchCards: {
    column: Column,
    requestId: Schema.Number,
    error: Schema.String,
  },
  ClickedRetryFetchCards: { column: Column },
  ClickedCard: { cardId: Schema.Number },
  ClickedMoveCard: { cardId: Schema.Number, direction: Direction },
  SucceededMoveCard: {},
  FailedMoveCard: {
    cardId: Schema.Number,
    fromColumn: Column,
    fromIndex: Schema.Number,
    error: Schema.String,
  },
  UpdatedNewCardTitle: { value: Schema.String },
  ClickedAddCard: {},
  SucceededAddCard: { localId: Schema.Number, cardId: Schema.Number },
  FailedAddCard: { localId: Schema.Number, error: Schema.String },
  UpdatedRenameInput: { value: Schema.String },
  ClickedRenameCard: {},
  SucceededRenameCard: {},
  FailedRenameCard: {
    cardId: Schema.Number,
    previousTitle: Schema.String,
    error: Schema.String,
  },
  ClickedArchiveCard: {},
  SucceededArchiveCard: {},
  FailedArchiveCard: {
    cardId: Schema.Number,
    title: Schema.String,
    done: Schema.Number,
    total: Schema.Number,
    column: Column,
    index: Schema.Number,
    error: Schema.String,
  },
  SucceededFetchChecklist: {
    requestId: Schema.Number,
    items: Schema.Array(ChecklistEntry),
  },
  FailedFetchChecklist: { requestId: Schema.Number, error: Schema.String },
  ClickedToggleItem: { itemId: Schema.Number, done: Schema.Boolean },
  SucceededToggleItem: {},
  FailedToggleItem: {
    cardId: Schema.Number,
    itemId: Schema.Number,
    done: Schema.Boolean,
    error: Schema.String,
  },
  UpdatedItemInput: { value: Schema.String },
  ClickedAddItem: {},
  SucceededAddItem: {
    cardId: Schema.Number,
    localId: Schema.Number,
    itemId: Schema.Number,
  },
  FailedAddItem: {
    cardId: Schema.Number,
    localId: Schema.Number,
    error: Schema.String,
  },
  SucceededFetchArchived: {
    requestId: Schema.Number,
    cards: Schema.Array(ArchivedCard),
  },
  FailedFetchArchived: { requestId: Schema.Number, error: Schema.String },
  ClickedRestoreCard: { cardId: Schema.Number },
  SucceededRestoreCard: {},
  FailedRestoreCard: {
    cardId: Schema.Number,
    title: Schema.String,
    index: Schema.Number,
    error: Schema.String,
  },
})
export type Message = typeof Message.Type
