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
import { ArchivedCard, BoardCard, Column } from './model'

// COMMAND

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

const attempt = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: errorText })

export const FetchColumn = Command.define('FetchColumn', {
  args: { session: Schema.Number, column: Column },
  messages: [Message.SucceededFetchColumn, Message.FailedFetchColumn],
  execute: ({ session, column }) =>
    attempt(() => fetchCards(column)).pipe(
      Effect.map(cards =>
        Message.SucceededFetchColumn({ session, column, cards }),
      ),
      Effect.catch(error =>
        Effect.succeed(Message.FailedFetchColumn({ session, column, error })),
      ),
    ),
})

export const MoveCard = Command.define('MoveCard', {
  args: {
    session: Schema.Number,
    id: Schema.Number,
    column: Column,
    index: Schema.Number,
    fromColumn: Column,
    fromIndex: Schema.Number,
  },
  messages: [Message.SucceededMoveCard, Message.FailedMoveCard],
  execute: ({ session, id, column, index, fromColumn, fromIndex }) =>
    attempt(() => moveCard(id, column, index)).pipe(
      Effect.map(() => Message.SucceededMoveCard({ session })),
      Effect.catch(error =>
        Effect.succeed(
          Message.FailedMoveCard({
            session,
            id,
            fromColumn,
            fromIndex,
            error,
          }),
        ),
      ),
    ),
})

export const RenameCard = Command.define('RenameCard', {
  args: {
    session: Schema.Number,
    id: Schema.Number,
    title: Schema.String,
    previousTitle: Schema.String,
  },
  messages: [Message.SucceededRenameCard, Message.FailedRenameCard],
  execute: ({ session, id, title, previousTitle }) =>
    attempt(() => renameCard(id, title)).pipe(
      Effect.map(() => Message.SucceededRenameCard({ session, id })),
      Effect.catch(error =>
        Effect.succeed(
          Message.FailedRenameCard({ session, id, previousTitle, error }),
        ),
      ),
    ),
})

export const AddCard = Command.define('AddCard', {
  args: { session: Schema.Number, key: Schema.String, title: Schema.String },
  messages: [Message.SucceededAddCard, Message.FailedAddCard],
  execute: ({ session, key, title }) =>
    attempt(() => addCard('todo', title)).pipe(
      Effect.map(({ id }) => Message.SucceededAddCard({ session, key, id })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedAddCard({ session, key, error })),
      ),
    ),
})

export const ArchiveCard = Command.define('ArchiveCard', {
  args: {
    session: Schema.Number,
    id: Schema.Number,
    card: BoardCard,
    column: Column,
    index: Schema.Number,
  },
  messages: [Message.SucceededArchiveCard, Message.FailedArchiveCard],
  execute: ({ session, id, card, column, index }) =>
    attempt(() => archiveCard(id)).pipe(
      Effect.map(() => Message.SucceededArchiveCard({ session })),
      Effect.catch(error =>
        Effect.succeed(
          Message.FailedArchiveCard({ session, card, column, index, error }),
        ),
      ),
    ),
})

export const FetchChecklist = Command.define('FetchChecklist', {
  args: { session: Schema.Number, id: Schema.Number },
  messages: [Message.SucceededFetchChecklist, Message.FailedFetchChecklist],
  execute: ({ session, id }) =>
    attempt(() => fetchChecklist(id)).pipe(
      Effect.map(items =>
        Message.SucceededFetchChecklist({ session, id, items }),
      ),
      Effect.catch(error =>
        Effect.succeed(Message.FailedFetchChecklist({ session, id, error })),
      ),
    ),
})

export const ToggleItem = Command.define('ToggleItem', {
  args: {
    session: Schema.Number,
    cardId: Schema.Number,
    itemId: Schema.Number,
    done: Schema.Boolean,
  },
  messages: [Message.SucceededToggleItem, Message.FailedToggleItem],
  execute: ({ session, cardId, itemId, done }) =>
    attempt(() => toggleItem(cardId, itemId, done)).pipe(
      Effect.map(() =>
        Message.SucceededToggleItem({ session, cardId, itemId, done }),
      ),
      Effect.catch(error =>
        Effect.succeed(
          Message.FailedToggleItem({ session, cardId, itemId, done, error }),
        ),
      ),
    ),
})

export const AddItem = Command.define('AddItem', {
  args: {
    session: Schema.Number,
    cardId: Schema.Number,
    key: Schema.String,
    text: Schema.String,
  },
  messages: [Message.SucceededAddItem, Message.FailedAddItem],
  execute: ({ session, cardId, key, text }) =>
    attempt(() => addItem(cardId, text)).pipe(
      Effect.map(({ id }) =>
        Message.SucceededAddItem({ session, cardId, key, id }),
      ),
      Effect.catch(error =>
        Effect.succeed(Message.FailedAddItem({ session, cardId, key, error })),
      ),
    ),
})

export const FetchArchived = Command.define('FetchArchived', {
  args: { session: Schema.Number },
  messages: [Message.SucceededFetchArchived, Message.FailedFetchArchived],
  execute: ({ session }) =>
    attempt(() => fetchArchived()).pipe(
      Effect.map(cards =>
        Message.SucceededFetchArchived({ session, cards }),
      ),
      Effect.catch(error =>
        Effect.succeed(Message.FailedFetchArchived({ session, error })),
      ),
    ),
})

export const RestoreCard = Command.define('RestoreCard', {
  args: {
    session: Schema.Number,
    card: ArchivedCard,
    index: Schema.Number,
  },
  messages: [Message.SucceededRestoreCard, Message.FailedRestoreCard],
  execute: ({ session, card, index }) =>
    attempt(() => restoreCard(card.id)).pipe(
      Effect.map(() =>
        Message.SucceededRestoreCard({ session, id: card.id }),
      ),
      Effect.catch(error =>
        Effect.succeed(
          Message.FailedRestoreCard({ session, card, index, error }),
        ),
      ),
    ),
})
