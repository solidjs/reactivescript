import { Effect, Schema } from 'effect'
import { Command } from 'foldkit'

import * as Api from './api.js'
import { ArchivedCard, Card, Column, Item } from './domain'
import { Message } from './message'

const UNEXPECTED_RESPONSE = 'unexpected response from the server'

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

const callApi = <S extends Schema.ConstraintCodec<unknown, unknown>>(
  response: S,
  call: () => Promise<unknown>,
): Effect.Effect<S['Type'], string> =>
  Effect.tryPromise({ try: call, catch: errorMessage }).pipe(
    Effect.flatMap(value =>
      Schema.decodeUnknownEffect(response)(value).pipe(
        Effect.mapError(() => UNEXPECTED_RESPONSE),
      ),
    ),
  )

// BOARD

export const FetchCards = Command.define('FetchCards', {
  args: { column: Column, requestId: Schema.Number },
  messages: [Message.SucceededFetchCards, Message.FailedFetchCards],
  execute: ({ column, requestId }) =>
    callApi(Schema.Array(Card), () => Api.fetchCards(column)).pipe(
      Effect.map(cards =>
        Message.SucceededFetchCards({ column, requestId, cards }),
      ),
      Effect.catch(error =>
        Effect.succeed(Message.FailedFetchCards({ column, requestId, error })),
      ),
    ),
})

const MoveResponse = Schema.Struct({ column: Column, index: Schema.Number })

export const MoveCard = Command.define('MoveCard', {
  args: {
    opId: Schema.Number,
    cardId: Schema.Number,
    column: Column,
    index: Schema.Number,
  },
  messages: [Message.SucceededMoveCard, Message.FailedMoveCard],
  execute: ({ opId, cardId, column, index }) =>
    callApi(MoveResponse, () => Api.moveCard(cardId, column, index)).pipe(
      Effect.map(moved =>
        Message.SucceededMoveCard({
          opId,
          column: moved.column,
          index: moved.index,
        }),
      ),
      Effect.catch(error =>
        Effect.succeed(Message.FailedMoveCard({ opId, error })),
      ),
    ),
})

const AddCardResponse = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
})

export const AddCard = Command.define('AddCard', {
  args: { opId: Schema.Number, title: Schema.String },
  messages: [Message.SucceededAddCard, Message.FailedAddCard],
  execute: ({ opId, title }) =>
    callApi(AddCardResponse, () => Api.addCard('todo', title)).pipe(
      Effect.map(added =>
        Message.SucceededAddCard({ opId, id: added.id, title: added.title }),
      ),
      Effect.catch(error =>
        Effect.succeed(Message.FailedAddCard({ opId, error })),
      ),
    ),
})

const RenameResponse = Schema.Struct({ title: Schema.String })

export const RenameCard = Command.define('RenameCard', {
  args: { opId: Schema.Number, cardId: Schema.Number, title: Schema.String },
  messages: [Message.SucceededRenameCard, Message.FailedRenameCard],
  execute: ({ opId, cardId, title }) =>
    callApi(RenameResponse, () => Api.renameCard(cardId, title)).pipe(
      Effect.map(renamed =>
        Message.SucceededRenameCard({ opId, title: renamed.title }),
      ),
      Effect.catch(error =>
        Effect.succeed(Message.FailedRenameCard({ opId, error })),
      ),
    ),
})

export const ArchiveCard = Command.define('ArchiveCard', {
  args: { opId: Schema.Number, cardId: Schema.Number },
  messages: [Message.SucceededArchiveCard, Message.FailedArchiveCard],
  execute: ({ opId, cardId }) =>
    Effect.tryPromise({
      try: () => Api.archiveCard(cardId),
      catch: errorMessage,
    }).pipe(
      Effect.as(Message.SucceededArchiveCard({ opId })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedArchiveCard({ opId, error })),
      ),
    ),
})

// CHECKLIST

export const FetchChecklist = Command.define('FetchChecklist', {
  args: { cardId: Schema.Number, requestId: Schema.Number },
  messages: [Message.SucceededFetchChecklist, Message.FailedFetchChecklist],
  execute: ({ cardId, requestId }) =>
    callApi(Schema.Array(Item), () => Api.fetchChecklist(cardId)).pipe(
      Effect.map(items => Message.SucceededFetchChecklist({ requestId, items })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedFetchChecklist({ requestId, error })),
      ),
    ),
})

const ToggleResponse = Schema.Struct({ done: Schema.Boolean })

export const ToggleItem = Command.define('ToggleItem', {
  args: {
    opId: Schema.Number,
    cardId: Schema.Number,
    itemId: Schema.Number,
    done: Schema.Boolean,
  },
  messages: [Message.SucceededToggleItem, Message.FailedToggleItem],
  execute: ({ opId, cardId, itemId, done }) =>
    callApi(ToggleResponse, () => Api.toggleItem(cardId, itemId, done)).pipe(
      Effect.map(toggled =>
        Message.SucceededToggleItem({ opId, done: toggled.done }),
      ),
      Effect.catch(error =>
        Effect.succeed(Message.FailedToggleItem({ opId, error })),
      ),
    ),
})

export const AddItem = Command.define('AddItem', {
  args: { opId: Schema.Number, cardId: Schema.Number, text: Schema.String },
  messages: [Message.SucceededAddItem, Message.FailedAddItem],
  execute: ({ opId, cardId, text }) =>
    callApi(Item, () => Api.addItem(cardId, text)).pipe(
      Effect.map(item => Message.SucceededAddItem({ opId, item })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedAddItem({ opId, error })),
      ),
    ),
})

// ARCHIVE

export const FetchArchived = Command.define('FetchArchived', {
  args: { requestId: Schema.Number },
  messages: [Message.SucceededFetchArchived, Message.FailedFetchArchived],
  execute: ({ requestId }) =>
    callApi(Schema.Array(ArchivedCard), () => Api.fetchArchived()).pipe(
      Effect.map(cards => Message.SucceededFetchArchived({ requestId, cards })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedFetchArchived({ requestId, error })),
      ),
    ),
})

export const RestoreCard = Command.define('RestoreCard', {
  args: { opId: Schema.Number, cardId: Schema.Number },
  messages: [Message.SucceededRestoreCard, Message.FailedRestoreCard],
  execute: ({ opId, cardId }) =>
    Effect.tryPromise({
      try: () => Api.restoreCard(cardId),
      catch: errorMessage,
    }).pipe(
      Effect.as(Message.SucceededRestoreCard({ opId })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedRestoreCard({ opId, error })),
      ),
    ),
})
