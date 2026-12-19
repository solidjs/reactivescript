import { Schema } from 'effect'
import { defineMessageUnion } from 'foldkit/message'

import { Archived, Card, ColumnId, Item } from './domain'

export const Tab = Schema.Literals(['board', 'archive'])
export type Tab = typeof Tab.Type

export const Message = defineMessageUnion({
  ClickedTab: { tab: Tab },

  ClickedRetry: { column: ColumnId },
  SucceededFetchCards: { epoch: Schema.Number, column: ColumnId, cards: Schema.Array(Card) },
  FailedFetchCards: { epoch: Schema.Number, column: ColumnId, error: Schema.String },

  ClickedMove: { cardId: Schema.Number, column: ColumnId, index: Schema.Number },
  SucceededMoveCard: { epoch: Schema.Number, opId: Schema.Number },
  FailedMoveCard: { epoch: Schema.Number, opId: Schema.Number, error: Schema.String },

  UpdatedNewCardInput: { value: Schema.String },
  ClickedAddCard: {},
  SucceededAddCard: { epoch: Schema.Number, opId: Schema.Number, id: Schema.Number, title: Schema.String },
  FailedAddCard: { epoch: Schema.Number, opId: Schema.Number, error: Schema.String },

  ClickedCard: { cardId: Schema.Number },

  UpdatedTitleInput: { value: Schema.String },
  ClickedRename: {},
  SucceededRenameCard: { epoch: Schema.Number, opId: Schema.Number, title: Schema.String },
  FailedRenameCard: { epoch: Schema.Number, opId: Schema.Number, error: Schema.String },

  ClickedArchive: {},
  SucceededArchiveCard: { epoch: Schema.Number, opId: Schema.Number },
  FailedArchiveCard: { epoch: Schema.Number, opId: Schema.Number, error: Schema.String },

  SucceededFetchChecklist: { epoch: Schema.Number, token: Schema.Number, cardId: Schema.Number, items: Schema.Array(Item) },
  FailedFetchChecklist: { epoch: Schema.Number, token: Schema.Number, cardId: Schema.Number, error: Schema.String },

  ClickedToggle: { itemId: Schema.Number, done: Schema.Boolean },
  SucceededToggleItem: { epoch: Schema.Number, opId: Schema.Number, itemId: Schema.Number, done: Schema.Boolean },
  FailedToggleItem: { epoch: Schema.Number, opId: Schema.Number, error: Schema.String },

  UpdatedItemInput: { value: Schema.String },
  ClickedAddItem: {},
  SucceededAddItem: { epoch: Schema.Number, opId: Schema.Number, item: Item },
  FailedAddItem: { epoch: Schema.Number, opId: Schema.Number, error: Schema.String },

  SucceededFetchArchived: { epoch: Schema.Number, rows: Schema.Array(Archived) },
  FailedFetchArchived: { epoch: Schema.Number, error: Schema.String },

  ClickedRestore: { cardId: Schema.Number },
  SucceededRestoreCard: { epoch: Schema.Number, opId: Schema.Number },
  FailedRestoreCard: { epoch: Schema.Number, opId: Schema.Number, error: Schema.String },
})
export type Message = typeof Message.Type
