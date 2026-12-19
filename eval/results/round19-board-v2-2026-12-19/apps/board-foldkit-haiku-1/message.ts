import { Schema } from 'effect'
import { defineMessageUnion } from 'foldkit/message'

import { Archived, CardData, Card, Column, Direction, ItemData } from './model'

// MESSAGE

export const Message = defineMessageUnion({
  ClickedBoardTab: {},
  ClickedArchiveTab: {},
  SucceededFetchCards: { column: Column, cards: Schema.Array(CardData) },
  FailedFetchCards: { column: Column, message: Schema.String },
  ClickedRetryFetchCards: { column: Column },
  UpdatedNewCardDraft: { text: Schema.String },
  ClickedAddCard: {},
  SucceededAddCard: { key: Schema.Number, id: Schema.Number },
  FailedAddCard: { key: Schema.Number, message: Schema.String },
  ClickedMoveCard: { id: Schema.Number, direction: Direction },
  SucceededMoveCard: { id: Schema.Number },
  FailedMoveCard: {
    id: Schema.Number,
    fromColumn: Column,
    fromIndex: Schema.Number,
    message: Schema.String,
  },
  ClickedCard: { id: Schema.Number },
  UpdatedRenameDraft: { text: Schema.String },
  ClickedRename: {},
  SucceededRenameCard: { id: Schema.Number },
  FailedRenameCard: {
    id: Schema.Number,
    previousTitle: Schema.String,
    message: Schema.String,
  },
  ClickedArchiveCard: {},
  SucceededArchiveCard: { id: Schema.Number },
  FailedArchiveCard: {
    card: Card,
    column: Column,
    index: Schema.Number,
    message: Schema.String,
  },
  SucceededFetchChecklist: {
    cardId: Schema.Number,
    items: Schema.Array(ItemData),
  },
  FailedFetchChecklist: { cardId: Schema.Number, message: Schema.String },
  ClickedToggleItem: { itemId: Schema.Number },
  SucceededToggleItem: { cardId: Schema.Number, itemId: Schema.Number },
  FailedToggleItem: {
    cardId: Schema.Number,
    itemId: Schema.Number,
    done: Schema.Boolean,
    message: Schema.String,
  },
  UpdatedItemDraft: { text: Schema.String },
  ClickedAddItem: {},
  SucceededAddItem: {
    cardId: Schema.Number,
    key: Schema.Number,
    id: Schema.Number,
  },
  FailedAddItem: {
    cardId: Schema.Number,
    key: Schema.Number,
    message: Schema.String,
  },
  SucceededFetchArchived: { cards: Schema.Array(Archived) },
  FailedFetchArchived: { message: Schema.String },
  ClickedRestoreCard: { id: Schema.Number },
  SucceededRestoreCard: { id: Schema.Number },
  FailedRestoreCard: {
    card: Archived,
    index: Schema.Number,
    message: Schema.String,
  },
})
export type Message = typeof Message.Type
