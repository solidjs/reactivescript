import { Array, Effect, Option, Schema } from 'effect'
import { Command, Submodel, type Update } from 'foldkit'
import type { Html, HtmlBuilder } from 'foldkit/html'
import { defineMessageUnion } from 'foldkit/message'
import { defineTaggedUnion } from 'foldkit/schema'
import { modifyFields } from 'foldkit/struct'

import * as Api from './api.js'
import { attempt } from './attempt'
import { ArchivedCard } from './domain'

// MODEL

export const ArchiveState = defineTaggedUnion({
  ArchiveLoading: {},
  ArchiveFailed: { error: Schema.String },
  ArchiveLoaded: { cards: Schema.Array(ArchivedCard) },
})
export type ArchiveState = typeof ArchiveState.Type

export const Model = Schema.Struct({
  archive: ArchiveState,
  requestId: Schema.Number,
  lastConfirmedOpId: Schema.Number,
  nextId: Schema.Number,
  pendingRestores: Schema.Array(
    Schema.Struct({ opId: Schema.Number, cardId: Schema.Number }),
  ),
  maybeRestoreError: Schema.Option(Schema.String),
})
export type Model = typeof Model.Type

// MESSAGE

export const Message = defineMessageUnion({
  ClickedRestore: { cardId: Schema.Number },
  SucceededFetchArchived: {
    requestId: Schema.Number,
    cards: Schema.Array(ArchivedCard),
  },
  FailedFetchArchived: { requestId: Schema.Number, error: Schema.String },
  SucceededRestoreCard: { opId: Schema.Number },
  FailedRestoreCard: { opId: Schema.Number, error: Schema.String },
})
export type Message = typeof Message.Type

// COMMAND

export const FetchArchived = Command.define('FetchArchived', {
  args: { requestId: Schema.Number },
  messages: [Message.SucceededFetchArchived, Message.FailedFetchArchived],
  execute: ({ requestId }) =>
    attempt(() => Api.fetchArchived()).pipe(
      Effect.map(cards =>
        Message.SucceededFetchArchived({
          requestId,
          cards: Array.map(cards, ({ id, title }) => ({ id, title })),
        }),
      ),
      Effect.catch(error =>
        Effect.succeed(Message.FailedFetchArchived({ requestId, error })),
      ),
    ),
})

export const RestoreCard = Command.define('RestoreCard', {
  args: { opId: Schema.Number, cardId: Schema.Number },
  messages: [Message.SucceededRestoreCard, Message.FailedRestoreCard],
  execute: ({ opId, cardId }) =>
    attempt(() => Api.restoreCard(cardId)).pipe(
      Effect.as(Message.SucceededRestoreCard({ opId })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedRestoreCard({ opId, error })),
      ),
    ),
})

// UPDATE

export type UpdateReturn = Update.Return<Model, Message>
type Step = Update.Step<Model, Message>

const sendArchiveRequest: Step = model => {
  const requestId = model.nextId
  return {
    model: modifyFields(model, {
      nextId: nextId => nextId + 1,
      requestId: () => requestId,
    }),
    commands: [FetchArchived({ requestId })],
  }
}

const refreshArchive: Step = model =>
  ArchiveState.match(model.archive, {
    ArchiveLoading: () => ({ model }),
    ArchiveFailed: () => ({ model }),
    ArchiveLoaded: () => sendArchiveRequest(model),
  })

const findRestore = (model: Model, opId: number) =>
  Array.findFirst(model.pendingRestores, restore => restore.opId === opId)

const withoutRestore = (model: Model, opId: number): Model =>
  modifyFields(model, {
    pendingRestores: restores =>
      Array.filter(restores, restore => restore.opId !== opId),
  })

export const update = (model: Model, message: Message) =>
  Message.match<UpdateReturn>(message, {
    ClickedRestore: ({ cardId }) => {
      const isListed = Array.some(shownArchive(model), card => card.id === cardId)
      if (!isListed) {
        return { model }
      }
      const opId = model.nextId
      return {
        model: modifyFields(model, {
          nextId: nextId => nextId + 1,
          pendingRestores: restores =>
            Array.append(restores, { opId, cardId }),
          maybeRestoreError: () => Option.none(),
        }),
        commands: [RestoreCard({ opId, cardId })],
      }
    },

    SucceededFetchArchived: ({ requestId, cards }) => {
      if (requestId !== model.requestId) {
        return { model }
      }
      if (model.lastConfirmedOpId > requestId) {
        return sendArchiveRequest(model)
      }
      return {
        model: modifyFields(model, {
          archive: () => ArchiveState.ArchiveLoaded({ cards }),
        }),
      }
    },

    FailedFetchArchived: ({ requestId, error }) => {
      if (requestId !== model.requestId) {
        return { model }
      }
      return ArchiveState.match(model.archive, {
        ArchiveLoaded: () => ({ model }),
        ArchiveFailed: () => ({ model }),
        ArchiveLoading: () => ({
          model: modifyFields(model, {
            archive: () => ArchiveState.ArchiveFailed({ error }),
          }),
        }),
      })
    },

    SucceededRestoreCard: ({ opId }) =>
      Option.match(findRestore(model, opId), {
        onNone: () => ({ model }),
        onSome: ({ cardId }) => ({
          model: modifyFields(withoutRestore(model, opId), {
            lastConfirmedOpId: lastOpId => Math.max(lastOpId, opId),
            archive: archive =>
              ArchiveState.match(archive, {
                ArchiveLoading: () => archive,
                ArchiveFailed: () => archive,
                ArchiveLoaded: ({ cards }) =>
                  ArchiveState.ArchiveLoaded({
                    cards: Array.filter(cards, card => card.id !== cardId),
                  }),
              }),
          }),
        }),
      }),

    FailedRestoreCard: ({ opId, error }) =>
      Option.match(findRestore(model, opId), {
        onNone: () => ({ model }),
        onSome: () =>
          refreshArchive(
            modifyFields(withoutRestore(model, opId), {
              maybeRestoreError: () => Option.some(error),
            }),
          ),
      }),
  })

// INIT

export const init = (): UpdateReturn =>
  sendArchiveRequest({
    archive: ArchiveState.ArchiveLoading(),
    requestId: -1,
    lastConfirmedOpId: -1,
    nextId: 0,
    pendingRestores: [],
    maybeRestoreError: Option.none(),
  })

// VIEW

const shownArchive = (model: Model): ReadonlyArray<ArchivedCard> =>
  ArchiveState.match(model.archive, {
    ArchiveLoading: () => [],
    ArchiveFailed: () => [],
    ArchiveLoaded: ({ cards }) =>
      Array.filter(
        cards,
        card =>
          !Array.some(
            model.pendingRestores,
            restore => restore.cardId === card.id,
          ),
      ),
  })

const archivedRowView = (
  card: ArchivedCard,
  h: HtmlBuilder<Message>,
): Html =>
  h.keyed('li')(
    `archived-${card.id}`,
    [h.Class('archived-row')],
    [
      h.span([h.DataAttribute('testid', 'archived-card')], [
        `#${card.id} ${card.title}`,
      ]),
      h.button(
        [
          h.Type('button'),
          h.DataAttribute('testid', 'restore'),
          h.AriaLabel(`Restore #${card.id} ${card.title}`),
          h.OnClick(Message.ClickedRestore({ cardId: card.id })),
        ],
        ['Restore'],
      ),
    ],
  )

export const view = Submodel.defineView<Model, Message>((model, h): Html =>
  h.div(
    [h.Class('archive-page')],
    [
      h.h2([], ['Archive']),
      Option.match(model.maybeRestoreError, {
        onNone: () => h.empty,
        onSome: error =>
          h.p(
            [
              h.DataAttribute('testid', 'restore-error'),
              h.Class('error'),
              h.Role('alert'),
            ],
            [`restore error: ${error}`],
          ),
      }),
      h.div(
        [h.DataAttribute('testid', 'archived'), h.Class('archived')],
        [
          ArchiveState.match(model.archive, {
            ArchiveLoading: () => h.p([h.Class('status')], ['loading archive']),
            ArchiveFailed: ({ error }) =>
              h.p([h.Class('error'), h.Role('alert')], [
                `archive error: ${error}`,
              ]),
            ArchiveLoaded: () =>
              Array.match(shownArchive(model), {
                onEmpty: () => h.p([h.Class('status')], ['No archived cards']),
                onNonEmpty: cards =>
                  h.ul(
                    [h.Class('archived-list')],
                    Array.map(cards, card => archivedRowView(card, h)),
                  ),
              }),
          }),
        ],
      ),
    ],
  ),
)
