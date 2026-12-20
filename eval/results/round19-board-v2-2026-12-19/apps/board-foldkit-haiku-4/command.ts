import { Effect, Option, Schema } from 'effect'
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
import { ArchivedRow, Card, ChecklistItem, Column } from './model'

// COMMAND

const errorMessage = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause)

const attempt = <A, S, F>(
  run: () => Promise<A>,
  onSucceeded: (value: A) => S,
  onFailed: (error: string) => F,
) =>
  Effect.tryPromise({ try: run, catch: errorMessage }).pipe(
    Effect.map(onSucceeded),
    Effect.catch(error => Effect.succeed(onFailed(error))),
  )

const toCard = (card: {
  readonly id: number
  readonly title: string
  readonly done: number
  readonly total: number
}): Card => ({
  key: `card-${card.id}`,
  maybeId: Option.some(card.id),
  title: card.title,
  done: card.done,
  total: card.total,
})

const toChecklistItem = (item: {
  readonly id: number
  readonly text: string
  readonly done: boolean
}): ChecklistItem => ({
  key: `item-${item.id}`,
  maybeId: Option.some(item.id),
  text: item.text,
  done: item.done,
})

export const FetchCards = Command.define('FetchCards', {
  args: { generation: Schema.Number, column: Column },
  messages: [Message.SucceededFetchCards, Message.FailedFetchCards],
  execute: ({ generation, column }) =>
    attempt(
      () => fetchCards(column),
      cards =>
        Message.SucceededFetchCards({
          generation,
          column,
          cards: cards.map(toCard),
        }),
      error => Message.FailedFetchCards({ generation, column, error }),
    ),
})

export const MoveCard = Command.define('MoveCard', {
  args: {
    generation: Schema.Number,
    key: Schema.String,
    id: Schema.Number,
    column: Column,
    index: Schema.Number,
    fromColumn: Column,
    fromIndex: Schema.Number,
  },
  messages: [Message.SucceededMoveCard, Message.FailedMoveCard],
  execute: ({ generation, key, id, column, index, fromColumn, fromIndex }) =>
    attempt(
      () => moveCard(id, column, index),
      () => Message.SucceededMoveCard({ generation }),
      error =>
        Message.FailedMoveCard({
          generation,
          key,
          fromColumn,
          fromIndex,
          error,
        }),
    ),
})

export const AddCard = Command.define('AddCard', {
  args: {
    generation: Schema.Number,
    key: Schema.String,
    title: Schema.String,
  },
  messages: [Message.SucceededAddCard, Message.FailedAddCard],
  execute: ({ generation, key, title }) =>
    attempt(
      () => addCard('todo', title),
      ({ id }) => Message.SucceededAddCard({ generation, key, id }),
      error => Message.FailedAddCard({ generation, key, error }),
    ),
})

export const FetchChecklist = Command.define('FetchChecklist', {
  args: { generation: Schema.Number, cardId: Schema.Number },
  messages: [Message.SucceededFetchChecklist, Message.FailedFetchChecklist],
  execute: ({ generation, cardId }) =>
    attempt(
      () => fetchChecklist(cardId),
      items =>
        Message.SucceededFetchChecklist({
          generation,
          cardId,
          items: items.map(toChecklistItem),
        }),
      error => Message.FailedFetchChecklist({ generation, cardId, error }),
    ),
})

export const RenameCard = Command.define('RenameCard', {
  args: {
    generation: Schema.Number,
    cardId: Schema.Number,
    title: Schema.String,
    previousTitle: Schema.String,
  },
  messages: [Message.SucceededRenameCard, Message.FailedRenameCard],
  execute: ({ generation, cardId, title, previousTitle }) =>
    attempt(
      () => renameCard(cardId, title),
      () => Message.SucceededRenameCard({ generation, cardId }),
      error =>
        Message.FailedRenameCard({
          generation,
          cardId,
          previousTitle,
          error,
        }),
    ),
})

export const ArchiveCard = Command.define('ArchiveCard', {
  args: {
    generation: Schema.Number,
    cardId: Schema.Number,
    card: Card,
    column: Column,
    index: Schema.Number,
  },
  messages: [Message.SucceededArchiveCard, Message.FailedArchiveCard],
  execute: ({ generation, cardId, card, column, index }) =>
    attempt(
      () => archiveCard(cardId),
      () => Message.SucceededArchiveCard({ generation }),
      error =>
        Message.FailedArchiveCard({ generation, card, column, index, error }),
    ),
})

export const ToggleItem = Command.define('ToggleItem', {
  args: {
    generation: Schema.Number,
    cardId: Schema.Number,
    key: Schema.String,
    itemId: Schema.Number,
    done: Schema.Boolean,
  },
  messages: [Message.SucceededToggleItem, Message.FailedToggleItem],
  execute: ({ generation, cardId, key, itemId, done }) =>
    attempt(
      () => toggleItem(cardId, itemId, done),
      () => Message.SucceededToggleItem({ generation }),
      error =>
        Message.FailedToggleItem({ generation, cardId, key, done, error }),
    ),
})

export const AddItem = Command.define('AddItem', {
  args: {
    generation: Schema.Number,
    cardId: Schema.Number,
    key: Schema.String,
    text: Schema.String,
  },
  messages: [Message.SucceededAddItem, Message.FailedAddItem],
  execute: ({ generation, cardId, key, text }) =>
    attempt(
      () => addItem(cardId, text),
      ({ id }) =>
        Message.SucceededAddItem({ generation, cardId, key, itemId: id }),
      error => Message.FailedAddItem({ generation, cardId, key, error }),
    ),
})

export const FetchArchived = Command.define('FetchArchived', {
  args: { generation: Schema.Number },
  messages: [Message.SucceededFetchArchived, Message.FailedFetchArchived],
  execute: ({ generation }) =>
    attempt(
      () => fetchArchived(),
      rows =>
        Message.SucceededFetchArchived({
          generation,
          rows: rows.map(({ id, title }) => ({ id, title })),
        }),
      error => Message.FailedFetchArchived({ generation, error }),
    ),
})

export const RestoreCard = Command.define('RestoreCard', {
  args: {
    generation: Schema.Number,
    row: ArchivedRow,
    index: Schema.Number,
  },
  messages: [Message.SucceededRestoreCard, Message.FailedRestoreCard],
  execute: ({ generation, row, index }) =>
    attempt(
      () => restoreCard(row.id),
      () => Message.SucceededRestoreCard({ generation }),
      error => Message.FailedRestoreCard({ generation, row, index, error }),
    ),
})
