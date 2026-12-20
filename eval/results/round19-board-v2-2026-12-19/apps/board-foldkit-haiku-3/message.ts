import { Schema } from 'effect'
import { defineMessageUnion } from 'foldkit/message'

import {
  ArchivedCard,
  BoardCard,
  Column,
  Direction,
  ServerCard,
  ServerItem,
} from './model'

// MESSAGE

export const Message = defineMessageUnion({
  ClickedBoardTab: {},
  ClickedArchiveTab: {},
  SucceededFetchColumn: {
    session: Schema.Number,
    column: Column,
    cards: Schema.Array(ServerCard),
  },
  FailedFetchColumn: {
    session: Schema.Number,
    column: Column,
    error: Schema.String,
  },
  ClickedRetryColumn: { column: Column },
  ClickedSelectCard: { id: Schema.Number },
  ClickedMoveCard: { id: Schema.Number, direction: Direction },
  SucceededMoveCard: { session: Schema.Number },
  FailedMoveCard: {
    session: Schema.Number,
    id: Schema.Number,
    fromColumn: Column,
    fromIndex: Schema.Number,
    error: Schema.String,
  },
  UpdatedNewCardInput: { value: Schema.String },
  ClickedAddCard: {},
  SucceededAddCard: {
    session: Schema.Number,
    key: Schema.String,
    id: Schema.Number,
  },
  FailedAddCard: {
    session: Schema.Number,
    key: Schema.String,
    error: Schema.String,
  },
  ClickedArchiveCard: {},
  SucceededArchiveCard: { session: Schema.Number },
  FailedArchiveCard: {
    session: Schema.Number,
    card: BoardCard,
    column: Column,
    index: Schema.Number,
    error: Schema.String,
  },
  UpdatedTitleInput: { value: Schema.String },
  ClickedRename: {},
  SucceededRenameCard: { session: Schema.Number, id: Schema.Number },
  FailedRenameCard: {
    session: Schema.Number,
    id: Schema.Number,
    previousTitle: Schema.String,
    error: Schema.String,
  },
  SucceededFetchChecklist: {
    session: Schema.Number,
    id: Schema.Number,
    items: Schema.Array(ServerItem),
  },
  FailedFetchChecklist: {
    session: Schema.Number,
    id: Schema.Number,
    error: Schema.String,
  },
  ClickedToggleItem: { itemId: Schema.Number, done: Schema.Boolean },
  SucceededToggleItem: {
    session: Schema.Number,
    cardId: Schema.Number,
    itemId: Schema.Number,
    done: Schema.Boolean,
  },
  FailedToggleItem: {
    session: Schema.Number,
    cardId: Schema.Number,
    itemId: Schema.Number,
    done: Schema.Boolean,
    error: Schema.String,
  },
  UpdatedItemInput: { value: Schema.String },
  ClickedAddItem: {},
  SucceededAddItem: {
    session: Schema.Number,
    cardId: Schema.Number,
    key: Schema.String,
    id: Schema.Number,
  },
  FailedAddItem: {
    session: Schema.Number,
    cardId: Schema.Number,
    key: Schema.String,
    error: Schema.String,
  },
  SucceededFetchArchived: {
    session: Schema.Number,
    cards: Schema.Array(ArchivedCard),
  },
  FailedFetchArchived: { session: Schema.Number, error: Schema.String },
  ClickedRestoreCard: { id: Schema.Number },
  SucceededRestoreCard: { session: Schema.Number, id: Schema.Number },
  FailedRestoreCard: {
    session: Schema.Number,
    card: ArchivedCard,
    index: Schema.Number,
    error: Schema.String,
  },
})
export type Message = typeof Message.Type
