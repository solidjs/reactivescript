import { Effect, Schema } from 'effect'
import { Command } from 'foldkit'

import {
  addCard,
  addItem,
  archiveCard,
  fetchArchived,
  fetchCards,
  fetchChecklist,
  moveCard,
  renameCard,
  restoreCard,
  toggleItem,
} from './api.js'
import { Message } from './message'
import { Column } from './model'

// COMMAND

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

const attempt = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: errorMessage })

export const FetchCards = Command.define('FetchCards', {
  args: { column: Column, requestId: Schema.Number },
  messages: [Message.SucceededFetchCards, Message.FailedFetchCards],
  execute: ({ column, requestId }) =>
    attempt(() => fetchCards(column)).pipe(
      Effect.map(cards => Message.SucceededFetchCards({ column, requestId, cards })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedFetchCards({ column, requestId, error })),
      ),
    ),
})

export const MoveCard = Command.define('MoveCard', {
  args: {
    cardId: Schema.Number,
    column: Column,
    index: Schema.Number,
    fromColumn: Column,
    fromIndex: Schema.Number,
  },
  messages: [Message.SucceededMoveCard, Message.FailedMoveCard],
  execute: ({ cardId, column, index, fromColumn, fromIndex }) =>
    attempt(() => moveCard(cardId, column, index)).pipe(
      Effect.map(() => Message.SucceededMoveCard()),
      Effect.catch(error =>
        Effect.succeed(
          Message.FailedMoveCard({ cardId, fromColumn, fromIndex, error }),
        ),
      ),
    ),
})

export const AddCard = Command.define('AddCard', {
  args: { localId: Schema.Number, title: Schema.String },
  messages: [Message.SucceededAddCard, Message.FailedAddCard],
  execute: ({ localId, title }) =>
    attempt(() => addCard('todo', title)).pipe(
      Effect.map(({ id }) => Message.SucceededAddCard({ localId, cardId: id })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedAddCard({ localId, error })),
      ),
    ),
})

export const RenameCard = Command.define('RenameCard', {
  args: {
    cardId: Schema.Number,
    title: Schema.String,
    previousTitle: Schema.String,
  },
  messages: [Message.SucceededRenameCard, Message.FailedRenameCard],
  execute: ({ cardId, title, previousTitle }) =>
    attempt(() => renameCard(cardId, title)).pipe(
      Effect.map(() => Message.SucceededRenameCard()),
      Effect.catch(error =>
        Effect.succeed(
          Message.FailedRenameCard({ cardId, previousTitle, error }),
        ),
      ),
    ),
})

export const ArchiveCard = Command.define('ArchiveCard', {
  args: {
    cardId: Schema.Number,
    title: Schema.String,
    done: Schema.Number,
    total: Schema.Number,
    column: Column,
    index: Schema.Number,
  },
  messages: [Message.SucceededArchiveCard, Message.FailedArchiveCard],
  execute: ({ cardId, title, done, total, column, index }) =>
    attempt(() => archiveCard(cardId)).pipe(
      Effect.map(() => Message.SucceededArchiveCard()),
      Effect.catch(error =>
        Effect.succeed(
          Message.FailedArchiveCard({
            cardId,
            title,
            done,
            total,
            column,
            index,
            error,
          }),
        ),
      ),
    ),
})

export const FetchChecklist = Command.define('FetchChecklist', {
  args: { cardId: Schema.Number, requestId: Schema.Number },
  messages: [
    Message.SucceededFetchChecklist,
    Message.FailedFetchChecklist,
  ],
  execute: ({ cardId, requestId }) =>
    attempt(() => fetchChecklist(cardId)).pipe(
      Effect.map(items =>
        Message.SucceededFetchChecklist({ requestId, items }),
      ),
      Effect.catch(error =>
        Effect.succeed(Message.FailedFetchChecklist({ requestId, error })),
      ),
    ),
})

export const ToggleItem = Command.define('ToggleItem', {
  args: {
    cardId: Schema.Number,
    itemId: Schema.Number,
    done: Schema.Boolean,
  },
  messages: [Message.SucceededToggleItem, Message.FailedToggleItem],
  execute: ({ cardId, itemId, done }) =>
    attempt(() => toggleItem(cardId, itemId, done)).pipe(
      Effect.map(() => Message.SucceededToggleItem()),
      Effect.catch(error =>
        Effect.succeed(
          Message.FailedToggleItem({ cardId, itemId, done, error }),
        ),
      ),
    ),
})

export const AddItem = Command.define('AddItem', {
  args: { cardId: Schema.Number, localId: Schema.Number, text: Schema.String },
  messages: [Message.SucceededAddItem, Message.FailedAddItem],
  execute: ({ cardId, localId, text }) =>
    attempt(() => addItem(cardId, text)).pipe(
      Effect.map(({ id }) =>
        Message.SucceededAddItem({ cardId, localId, itemId: id }),
      ),
      Effect.catch(error =>
        Effect.succeed(Message.FailedAddItem({ cardId, localId, error })),
      ),
    ),
})

export const FetchArchived = Command.define('FetchArchived', {
  args: { requestId: Schema.Number },
  messages: [Message.SucceededFetchArchived, Message.FailedFetchArchived],
  execute: ({ requestId }) =>
    attempt(() => fetchArchived()).pipe(
      Effect.map(cards => Message.SucceededFetchArchived({ requestId, cards })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedFetchArchived({ requestId, error })),
      ),
    ),
})

export const RestoreCard = Command.define('RestoreCard', {
  args: { cardId: Schema.Number, title: Schema.String, index: Schema.Number },
  messages: [Message.SucceededRestoreCard, Message.FailedRestoreCard],
  execute: ({ cardId, title, index }) =>
    attempt(() => restoreCard(cardId)).pipe(
      Effect.map(() => Message.SucceededRestoreCard()),
      Effect.catch(error =>
        Effect.succeed(Message.FailedRestoreCard({ cardId, title, index, error })),
      ),
    ),
})
