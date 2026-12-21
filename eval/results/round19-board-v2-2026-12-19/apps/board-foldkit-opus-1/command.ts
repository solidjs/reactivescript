import { Effect, Schema } from 'effect'
import { Command } from 'foldkit'

import * as Api from './api'
import { ColumnId } from './domain'
import { Message } from './message'

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

const callApi = <A, S, F>(
  request: () => Promise<A>,
  onSuccess: (value: A) => S,
  onFailure: (error: string) => F,
): Effect.Effect<S | F> =>
  Effect.tryPromise({ try: request, catch: errorMessage }).pipe(
    Effect.map((value): S | F => onSuccess(value)),
    Effect.catch(error => Effect.succeed<S | F>(onFailure(error))),
  )

export const FetchCards = Command.define('FetchCards', {
  args: { epoch: Schema.Number, column: ColumnId },
  messages: [Message.SucceededFetchCards, Message.FailedFetchCards],
  execute: ({ epoch, column }) =>
    callApi(
      () => Api.fetchCards(column),
      cards => Message.SucceededFetchCards({ epoch, column, cards }),
      error => Message.FailedFetchCards({ epoch, column, error }),
    ),
})

export const MoveCard = Command.define('MoveCard', {
  args: {
    epoch: Schema.Number,
    opId: Schema.Number,
    cardId: Schema.Number,
    column: ColumnId,
    index: Schema.Number,
  },
  messages: [Message.SucceededMoveCard, Message.FailedMoveCard],
  execute: ({ epoch, opId, cardId, column, index }) =>
    callApi(
      () => Api.moveCard(cardId, column, index),
      () => Message.SucceededMoveCard({ epoch, opId }),
      error => Message.FailedMoveCard({ epoch, opId, error }),
    ),
})

export const AddCard = Command.define('AddCard', {
  args: { epoch: Schema.Number, opId: Schema.Number, title: Schema.String },
  messages: [Message.SucceededAddCard, Message.FailedAddCard],
  execute: ({ epoch, opId, title }) =>
    callApi(
      () => Api.addCard('todo', title),
      card =>
        Message.SucceededAddCard({ epoch, opId, id: card.id, title: card.title }),
      error => Message.FailedAddCard({ epoch, opId, error }),
    ),
})

export const RenameCard = Command.define('RenameCard', {
  args: {
    epoch: Schema.Number,
    opId: Schema.Number,
    cardId: Schema.Number,
    title: Schema.String,
  },
  messages: [Message.SucceededRenameCard, Message.FailedRenameCard],
  execute: ({ epoch, opId, cardId, title }) =>
    callApi(
      () => Api.renameCard(cardId, title),
      renamed =>
        Message.SucceededRenameCard({ epoch, opId, title: renamed.title }),
      error => Message.FailedRenameCard({ epoch, opId, error }),
    ),
})

export const ArchiveCard = Command.define('ArchiveCard', {
  args: { epoch: Schema.Number, opId: Schema.Number, cardId: Schema.Number },
  messages: [Message.SucceededArchiveCard, Message.FailedArchiveCard],
  execute: ({ epoch, opId, cardId }) =>
    callApi(
      () => Api.archiveCard(cardId),
      () => Message.SucceededArchiveCard({ epoch, opId }),
      error => Message.FailedArchiveCard({ epoch, opId, error }),
    ),
})

export const FetchChecklist = Command.define('FetchChecklist', {
  args: { epoch: Schema.Number, token: Schema.Number, cardId: Schema.Number },
  messages: [Message.SucceededFetchChecklist, Message.FailedFetchChecklist],
  execute: ({ epoch, token, cardId }) =>
    callApi(
      () => Api.fetchChecklist(cardId),
      items => Message.SucceededFetchChecklist({ epoch, token, cardId, items }),
      error => Message.FailedFetchChecklist({ epoch, token, cardId, error }),
    ),
})

export const ToggleItem = Command.define('ToggleItem', {
  args: {
    epoch: Schema.Number,
    opId: Schema.Number,
    cardId: Schema.Number,
    itemId: Schema.Number,
    done: Schema.Boolean,
  },
  messages: [Message.SucceededToggleItem, Message.FailedToggleItem],
  execute: ({ epoch, opId, cardId, itemId, done }) =>
    callApi(
      () => Api.toggleItem(cardId, itemId, done),
      toggled =>
        Message.SucceededToggleItem({
          epoch,
          opId,
          itemId,
          done: toggled.done,
        }),
      error => Message.FailedToggleItem({ epoch, opId, error }),
    ),
})

export const AddItem = Command.define('AddItem', {
  args: {
    epoch: Schema.Number,
    opId: Schema.Number,
    cardId: Schema.Number,
    text: Schema.String,
  },
  messages: [Message.SucceededAddItem, Message.FailedAddItem],
  execute: ({ epoch, opId, cardId, text }) =>
    callApi(
      () => Api.addItem(cardId, text),
      item => Message.SucceededAddItem({ epoch, opId, item }),
      error => Message.FailedAddItem({ epoch, opId, error }),
    ),
})

export const FetchArchived = Command.define('FetchArchived', {
  args: { epoch: Schema.Number },
  messages: [Message.SucceededFetchArchived, Message.FailedFetchArchived],
  execute: ({ epoch }) =>
    callApi(
      () => Api.fetchArchived(),
      rows => Message.SucceededFetchArchived({ epoch, rows }),
      error => Message.FailedFetchArchived({ epoch, error }),
    ),
})

export const RestoreCard = Command.define('RestoreCard', {
  args: { epoch: Schema.Number, opId: Schema.Number, cardId: Schema.Number },
  messages: [Message.SucceededRestoreCard, Message.FailedRestoreCard],
  execute: ({ epoch, opId, cardId }) =>
    callApi(
      () => Api.restoreCard(cardId),
      () => Message.SucceededRestoreCard({ epoch, opId }),
      error => Message.FailedRestoreCard({ epoch, opId, error }),
    ),
})
