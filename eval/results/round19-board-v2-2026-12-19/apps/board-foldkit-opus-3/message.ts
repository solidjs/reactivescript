import { Schema } from 'effect'
import { defineMessageUnion } from 'foldkit/message'

import { ArchivedCard, Card, Column, Item, MoveDirection } from './domain'

export const Message = defineMessageUnion({
  ClickedBoardTab: {},
  ClickedArchiveTab: {},
  ClickedRetryColumn: { column: Column },
  ClickedMove: { cardId: Schema.Number, direction: MoveDirection },
  UpdatedNewCardInput: { value: Schema.String },
  SubmittedNewCard: {},
  ClickedCard: { cardId: Schema.Number },
  UpdatedTitleInput: { value: Schema.String },
  SubmittedRename: {},
  ClickedArchive: {},
  ClickedToggle: { itemId: Schema.Number },
  UpdatedItemInput: { value: Schema.String },
  SubmittedNewItem: {},
  ClickedRestore: { cardId: Schema.Number },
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
  SucceededMoveCard: {
    opId: Schema.Number,
    column: Column,
    index: Schema.Number,
  },
  FailedMoveCard: { opId: Schema.Number, error: Schema.String },
  SucceededAddCard: {
    opId: Schema.Number,
    id: Schema.Number,
    title: Schema.String,
  },
  FailedAddCard: { opId: Schema.Number, error: Schema.String },
  SucceededRenameCard: { opId: Schema.Number, title: Schema.String },
  FailedRenameCard: { opId: Schema.Number, error: Schema.String },
  SucceededArchiveCard: { opId: Schema.Number },
  FailedArchiveCard: { opId: Schema.Number, error: Schema.String },
  SucceededFetchChecklist: {
    requestId: Schema.Number,
    items: Schema.Array(Item),
  },
  FailedFetchChecklist: { requestId: Schema.Number, error: Schema.String },
  SucceededToggleItem: { opId: Schema.Number, done: Schema.Boolean },
  FailedToggleItem: { opId: Schema.Number, error: Schema.String },
  SucceededAddItem: { opId: Schema.Number, item: Item },
  FailedAddItem: { opId: Schema.Number, error: Schema.String },
  SucceededFetchArchived: {
    requestId: Schema.Number,
    cards: Schema.Array(ArchivedCard),
  },
  FailedFetchArchived: { requestId: Schema.Number, error: Schema.String },
  SucceededRestoreCard: { opId: Schema.Number },
  FailedRestoreCard: { opId: Schema.Number, error: Schema.String },
})
export type Message = typeof Message.Type
