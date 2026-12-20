import { Effect, Schema } from 'effect'
import { Command } from 'foldkit'

import * as Api from './api'
import { ArchivedCard, Card, Column } from './domain'
import { Message } from './message'

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

const callServer = <A>(run: () => Promise<A>): Effect.Effect<A, string> =>
  Effect.tryPromise({ try: run, catch: error => errorMessage(error) })

export const FetchCards = Command.define('FetchCards', {
  args: { visit: Schema.Number, column: Column },
  messages: [Message.SucceededFetchCards, Message.FailedFetchCards],
  execute: ({ visit, column }) =>
    callServer(() => Api.fetchCards(column)).pipe(
      Effect.map(cards => Message.SucceededFetchCards({ visit, column, cards })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedFetchCards({ visit, column, error })),
      ),
    ),
})

export const MoveCard = Command.define('MoveCard', {
  args: {
    visit: Schema.Number,
    key: Schema.Number,
    id: Schema.Number,
    column: Column,
    index: Schema.Number,
    fromColumn: Column,
    fromIndex: Schema.Number,
  },
  messages: [Message.SucceededMoveCard, Message.FailedMoveCard],
  execute: ({ visit, key, id, column, index, fromColumn, fromIndex }) =>
    callServer(() => Api.moveCard(id, column, index)).pipe(
      Effect.as(Message.SucceededMoveCard()),
      Effect.catch(error =>
        Effect.succeed(
          Message.FailedMoveCard({ visit, key, fromColumn, fromIndex, error }),
        ),
      ),
    ),
})

export const RenameCard = Command.define('RenameCard', {
  args: {
    visit: Schema.Number,
    key: Schema.Number,
    id: Schema.Number,
    title: Schema.String,
    previousTitle: Schema.String,
  },
  messages: [Message.SucceededRenameCard, Message.FailedRenameCard],
  execute: ({ visit, key, id, title, previousTitle }) =>
    callServer(() => Api.renameCard(id, title)).pipe(
      Effect.as(Message.SucceededRenameCard()),
      Effect.catch(error =>
        Effect.succeed(
          Message.FailedRenameCard({ visit, key, previousTitle, error }),
        ),
      ),
    ),
})

export const AddCard = Command.define('AddCard', {
  args: { visit: Schema.Number, key: Schema.Number, title: Schema.String },
  messages: [Message.SucceededAddCard, Message.FailedAddCard],
  execute: ({ visit, key, title }) =>
    callServer(() => Api.addCard('todo', title)).pipe(
      Effect.map(({ id }) => Message.SucceededAddCard({ visit, key, id })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedAddCard({ visit, key, error })),
      ),
    ),
})

export const ArchiveCard = Command.define('ArchiveCard', {
  args: {
    visit: Schema.Number,
    id: Schema.Number,
    card: Card,
    column: Column,
    index: Schema.Number,
  },
  messages: [Message.SucceededArchiveCard, Message.FailedArchiveCard],
  execute: ({ visit, id, card, column, index }) =>
    callServer(() => Api.archiveCard(id)).pipe(
      Effect.as(Message.SucceededArchiveCard()),
      Effect.catch(error =>
        Effect.succeed(
          Message.FailedArchiveCard({ visit, card, column, index, error }),
        ),
      ),
    ),
})

export const FetchChecklist = Command.define('FetchChecklist', {
  args: { visit: Schema.Number, id: Schema.Number },
  messages: [Message.SucceededFetchChecklist, Message.FailedFetchChecklist],
  execute: ({ visit, id }) =>
    callServer(() => Api.fetchChecklist(id)).pipe(
      Effect.map(items => Message.SucceededFetchChecklist({ visit, id, items })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedFetchChecklist({ visit, id, error })),
      ),
    ),
})

export const ToggleItem = Command.define('ToggleItem', {
  args: {
    visit: Schema.Number,
    cardKey: Schema.Number,
    key: Schema.Number,
    cardId: Schema.Number,
    itemId: Schema.Number,
    done: Schema.Boolean,
  },
  messages: [Message.SucceededToggleItem, Message.FailedToggleItem],
  execute: ({ visit, cardKey, key, cardId, itemId, done }) =>
    callServer(() => Api.toggleItem(cardId, itemId, done)).pipe(
      Effect.as(Message.SucceededToggleItem()),
      Effect.catch(error =>
        Effect.succeed(
          Message.FailedToggleItem({ visit, cardKey, key, done, error }),
        ),
      ),
    ),
})

export const AddItem = Command.define('AddItem', {
  args: {
    visit: Schema.Number,
    cardKey: Schema.Number,
    key: Schema.Number,
    cardId: Schema.Number,
    text: Schema.String,
  },
  messages: [Message.SucceededAddItem, Message.FailedAddItem],
  execute: ({ visit, cardKey, key, cardId, text }) =>
    callServer(() => Api.addItem(cardId, text)).pipe(
      Effect.map(({ id }) => Message.SucceededAddItem({ visit, key, id })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedAddItem({ visit, cardKey, key, error })),
      ),
    ),
})

export const FetchArchived = Command.define('FetchArchived', {
  args: { visit: Schema.Number },
  messages: [Message.SucceededFetchArchived, Message.FailedFetchArchived],
  execute: ({ visit }) =>
    callServer(() => Api.fetchArchived()).pipe(
      Effect.map(cards => Message.SucceededFetchArchived({ visit, cards })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedFetchArchived({ visit, error })),
      ),
    ),
})

export const RestoreCard = Command.define('RestoreCard', {
  args: {
    visit: Schema.Number,
    card: ArchivedCard,
    index: Schema.Number,
  },
  messages: [Message.SucceededRestoreCard, Message.FailedRestoreCard],
  execute: ({ visit, card, index }) =>
    callServer(() => Api.restoreCard(card.id)).pipe(
      Effect.as(Message.SucceededRestoreCard()),
      Effect.catch(error =>
        Effect.succeed(Message.FailedRestoreCard({ visit, card, index, error })),
      ),
    ),
})
