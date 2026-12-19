import { Effect, Schema } from 'effect'
import { Command } from 'foldkit'

import * as Api from './api.js'
import { ArchivedCard, Card, ColumnId, Item } from './domain'
import { Message } from './message'

const describeError = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

const callApi = <A>(
  schema: Schema.Codec<A, unknown>,
  call: () => Promise<unknown>,
): Effect.Effect<A, string> =>
  Effect.tryPromise({ try: call, catch: describeError }).pipe(
    Effect.flatMap(response =>
      Schema.decodeUnknownEffect(schema)(response).pipe(
        Effect.mapError(() => 'unexpected answer from the server'),
      ),
    ),
  )

const Ack = Schema.Struct({})

// BOARD

export const FetchCards = Command.define('FetchCards', {
  args: { pageId: Schema.Number, column: ColumnId, requestId: Schema.Number },
  messages: [Message.SucceededFetchCards, Message.FailedFetchCards],
  execute: ({ pageId, column, requestId }) =>
    callApi(Schema.Array(Card), () => Api.fetchCards(column)).pipe(
      Effect.map(cards =>
        Message.SucceededFetchCards({ pageId, column, requestId, cards }),
      ),
      Effect.catch(error =>
        Effect.succeed(
          Message.FailedFetchCards({ pageId, column, requestId, error }),
        ),
      ),
    ),
})

const MoveAnswer = Schema.Struct({ column: Schema.String, index: Schema.Number })

export const MoveCard = Command.define('MoveCard', {
  args: {
    pageId: Schema.Number,
    opId: Schema.Number,
    cardId: Schema.Number,
    column: ColumnId,
    index: Schema.Number,
  },
  messages: [Message.SucceededMoveCard, Message.FailedMoveCard],
  execute: ({ pageId, opId, cardId, column, index }) =>
    callApi(MoveAnswer, () => Api.moveCard(cardId, column, index)).pipe(
      Effect.map(answer =>
        Message.SucceededMoveCard({
          pageId,
          opId,
          column: answer.column,
          index: answer.index,
        }),
      ),
      Effect.catch(error =>
        Effect.succeed(Message.FailedMoveCard({ pageId, opId, error })),
      ),
    ),
})

const CardAnswer = Schema.Struct({ id: Schema.Number, title: Schema.String })

export const AddCard = Command.define('AddCard', {
  args: { pageId: Schema.Number, opId: Schema.Number, title: Schema.String },
  messages: [Message.SucceededAddCard, Message.FailedAddCard],
  execute: ({ pageId, opId, title }) =>
    callApi(CardAnswer, () => Api.addCard('todo', title)).pipe(
      Effect.map(answer =>
        Message.SucceededAddCard({
          pageId,
          opId,
          id: answer.id,
          title: answer.title,
        }),
      ),
      Effect.catch(error =>
        Effect.succeed(Message.FailedAddCard({ pageId, opId, error })),
      ),
    ),
})

export const RenameCard = Command.define('RenameCard', {
  args: {
    pageId: Schema.Number,
    opId: Schema.Number,
    cardId: Schema.Number,
    title: Schema.String,
  },
  messages: [Message.SucceededRenameCard, Message.FailedRenameCard],
  execute: ({ pageId, opId, cardId, title }) =>
    callApi(CardAnswer, () => Api.renameCard(cardId, title)).pipe(
      Effect.map(answer =>
        Message.SucceededRenameCard({ pageId, opId, title: answer.title }),
      ),
      Effect.catch(error =>
        Effect.succeed(Message.FailedRenameCard({ pageId, opId, error })),
      ),
    ),
})

export const ArchiveCard = Command.define('ArchiveCard', {
  args: { pageId: Schema.Number, opId: Schema.Number, cardId: Schema.Number },
  messages: [Message.SucceededArchiveCard, Message.FailedArchiveCard],
  execute: ({ pageId, opId, cardId }) =>
    callApi(Ack, () => Api.archiveCard(cardId)).pipe(
      Effect.as(Message.SucceededArchiveCard({ pageId, opId })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedArchiveCard({ pageId, opId, error })),
      ),
    ),
})

// CHECKLIST

export const FetchChecklist = Command.define('FetchChecklist', {
  args: { pageId: Schema.Number, cardId: Schema.Number, requestId: Schema.Number },
  messages: [Message.SucceededFetchChecklist, Message.FailedFetchChecklist],
  execute: ({ pageId, cardId, requestId }) =>
    callApi(Schema.Array(Item), () => Api.fetchChecklist(cardId)).pipe(
      Effect.map(items =>
        Message.SucceededFetchChecklist({ pageId, cardId, requestId, items }),
      ),
      Effect.catch(error =>
        Effect.succeed(
          Message.FailedFetchChecklist({ pageId, cardId, requestId, error }),
        ),
      ),
    ),
})

const ToggleAnswer = Schema.Struct({ done: Schema.Boolean })

export const ToggleItem = Command.define('ToggleItem', {
  args: {
    pageId: Schema.Number,
    opId: Schema.Number,
    cardId: Schema.Number,
    itemId: Schema.Number,
    done: Schema.Boolean,
  },
  messages: [Message.SucceededToggleItem, Message.FailedToggleItem],
  execute: ({ pageId, opId, cardId, itemId, done }) =>
    callApi(ToggleAnswer, () => Api.toggleItem(cardId, itemId, done)).pipe(
      Effect.map(answer =>
        Message.SucceededToggleItem({ pageId, opId, done: answer.done }),
      ),
      Effect.catch(error =>
        Effect.succeed(Message.FailedToggleItem({ pageId, opId, error })),
      ),
    ),
})

export const AddItem = Command.define('AddItem', {
  args: {
    pageId: Schema.Number,
    opId: Schema.Number,
    cardId: Schema.Number,
    text: Schema.String,
  },
  messages: [Message.SucceededAddItem, Message.FailedAddItem],
  execute: ({ pageId, opId, cardId, text }) =>
    callApi(Item, () => Api.addItem(cardId, text)).pipe(
      Effect.map(item => Message.SucceededAddItem({ pageId, opId, item })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedAddItem({ pageId, opId, error })),
      ),
    ),
})

// ARCHIVE

export const FetchArchived = Command.define('FetchArchived', {
  args: { pageId: Schema.Number },
  messages: [Message.SucceededFetchArchived, Message.FailedFetchArchived],
  execute: ({ pageId }) =>
    callApi(Schema.Array(ArchivedCard), () => Api.fetchArchived()).pipe(
      Effect.map(cards => Message.SucceededFetchArchived({ pageId, cards })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedFetchArchived({ pageId, error })),
      ),
    ),
})

export const RestoreCard = Command.define('RestoreCard', {
  args: { pageId: Schema.Number, opId: Schema.Number, cardId: Schema.Number },
  messages: [Message.SucceededRestoreCard, Message.FailedRestoreCard],
  execute: ({ pageId, opId, cardId }) =>
    callApi(Ack, () => Api.restoreCard(cardId)).pipe(
      Effect.as(Message.SucceededRestoreCard({ pageId, opId })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedRestoreCard({ pageId, opId, error })),
      ),
    ),
})
