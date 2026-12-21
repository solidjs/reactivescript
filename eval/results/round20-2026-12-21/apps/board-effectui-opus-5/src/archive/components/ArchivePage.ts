import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Archived } from "../../domain/Board.ts"
import { Api } from "../../board/services/Api.ts"

export const ArchiveMessage = UiSchema.TaggedEnum({
  LoadedArchive: { req: Schema.Number, cards: Schema.Array(Archived) },
  FailedLoadArchive: { req: Schema.Number, message: Schema.String },
  ClickedRetry: {},
  ClickedRestore: { cardId: Schema.Number },
  SucceededRestore: { opId: Schema.Number },
  FailedRestore: { opId: Schema.Number, message: Schema.String }
})
type ArchiveMessage = typeof ArchiveMessage.Type

class LoadArchive extends Command.Service<LoadArchive>()("archive/LoadArchive", {
  args: { req: Schema.Number },
  success: ArchiveMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ req }) =>
      api.fetchArchived().pipe(Effect.match({
        onSuccess: (cards) => ArchiveMessage.LoadedArchive({ req, cards }),
        onFailure: (message) => ArchiveMessage.FailedLoadArchive({ req, message })
      }))
  }))
}

class RestoreCard extends Command.Service<RestoreCard>()("archive/RestoreCard", {
  args: { opId: Schema.Number, cardId: Schema.Number },
  success: ArchiveMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ cardId, opId }) =>
      api.restoreCard(cardId).pipe(Effect.match({
        onSuccess: () => ArchiveMessage.SucceededRestore({ opId }),
        onFailure: (message) => ArchiveMessage.FailedRestore({ opId, message })
      }))
  }))
}

const Restore = Schema.Struct({
  opId: Schema.Number,
  cardId: Schema.Number,
  state: Schema.Literals(["pending", "accepted"])
})
type Restore = typeof Restore.Type

// What the server last said, with the restores still out laid over it. A load
// asked before a restore went out is dropped and asked again once none are out.
const ArchiveModel = Schema.Struct({
  cards: Schema.NullOr(Schema.Array(Archived)),
  loading: Schema.Boolean,
  error: Schema.NullOr(Schema.String),
  req: Schema.Number,
  epoch: Schema.Number,
  askEpoch: Schema.Number,
  dirty: Schema.Boolean,
  ops: Schema.Array(Restore),
  nextId: Schema.Number,
  restoreError: Schema.NullOr(Schema.String)
})
type ArchiveModel = typeof ArchiveModel.Type

type Next = {
  readonly model: ArchiveModel
  readonly commands: ReadonlyArray<ReturnType<typeof LoadArchive.make> | ReturnType<typeof RestoreCard.make>>
}

const shownOf = (model: ArchiveModel): ReadonlyArray<Archived> | null => {
  if (model.cards === null) return null
  const gone = new Set(model.ops.map((op) => op.cardId))
  return model.cards.filter((card) => !gone.has(card.id))
}

const ask = (model: ArchiveModel): Next => {
  const req = model.nextId
  return {
    model: {
      ...model,
      nextId: req + 1,
      req,
      loading: true,
      error: model.cards === null ? null : model.error,
      askEpoch: model.epoch,
      dirty: false
    },
    commands: [LoadArchive.make({ req })]
  }
}

const settle = (model: ArchiveModel): Next => {
  let cards = model.cards
  let ops = model.ops
  while (ops.length > 0 && ops[0]!.state === "accepted") {
    const { cardId } = ops[0]!
    cards = cards === null ? null : cards.filter((card) => card.id !== cardId)
    ops = ops.slice(1)
  }
  const next = { ...model, cards, ops }
  return ops.length === 0 && next.dirty ? ask(next) : { model: next, commands: [] }
}

const handle = (model: ArchiveModel, message: ArchiveMessage): Next =>
  ArchiveMessage.match(message, {
    LoadedArchive: ({ cards, req }): Next => {
      if (req !== model.req) return { model, commands: [] }
      if (model.epoch !== model.askEpoch) {
        return { model: { ...model, loading: false, dirty: true }, commands: [] }
      }
      return { model: { ...model, cards, loading: false, error: null }, commands: [] }
    },
    FailedLoadArchive: ({ message, req }): Next => {
      if (req !== model.req) return { model, commands: [] }
      return {
        model: { ...model, loading: false, error: model.cards === null ? message : null },
        commands: []
      }
    },
    ClickedRetry: (): Next => model.loading ? { model, commands: [] } : ask(model),
    ClickedRestore: ({ cardId }): Next => {
      const shown = shownOf(model)
      if (shown === null || !shown.some((card) => card.id === cardId)) return { model, commands: [] }
      const opId = model.nextId
      return {
        model: {
          ...model,
          nextId: opId + 1,
          epoch: model.epoch + 1,
          dirty: true,
          restoreError: null,
          ops: [...model.ops, { opId, cardId, state: "pending" }]
        },
        commands: [RestoreCard.make({ opId, cardId })]
      }
    },
    SucceededRestore: ({ opId }): Next => {
      if (!model.ops.some((op) => op.opId === opId)) return { model, commands: [] }
      return settle({
        ...model,
        ops: model.ops.map((op): Restore => op.opId === opId ? { ...op, state: "accepted" } : op)
      })
    },
    FailedRestore: ({ message, opId }): Next => {
      if (!model.ops.some((op) => op.opId === opId)) return { model, commands: [] }
      return settle({ ...model, restoreError: message, ops: model.ops.filter((op) => op.opId !== opId) })
    }
  })

const testid = "data-testid"

export const ArchivePageNoDeps = Html.component({
  name: "ArchivePage",
  model: ArchiveModel,
  message: ArchiveMessage
}).make({
  init: ($) =>
    $.set({
      cards: null,
      loading: true,
      error: null,
      req: 0,
      epoch: 0,
      askEpoch: 0,
      dirty: false,
      ops: [],
      nextId: 1,
      restoreError: null
    }).run(LoadArchive.make({ req: 0 })),
  update: ($, message) => {
    const { commands, model } = handle($.model, message)
    return commands.length === 0 ? $.set(model) : $.set(model).run(...commands)
  },
  view: (h, model) => {
    const shown = shownOf(model)
    return h.div.class("archive-page").children(
      h.h2("Archive"),
      model.restoreError !== null &&
        h.p.attrs({ [testid]: "restore-error", role: "alert" }).class("error").children(
          `restore error: ${model.restoreError}`
        ),
      h.div.attrs({ [testid]: "archived" }).class("archived").children(
        shown !== null
          ? shown.length === 0
            ? h.p.class("muted").children("No archived cards")
            : h.ul.children(shown.map((card) =>
              h.li.key(`c${card.id}`).class("card-row").children(
                h.span.attr(testid, "archived-card").class("card").children(`#${card.id} ${card.title}`),
                h.button
                  .attrs({ [testid]: "restore", type: "button" })
                  .on("click", ArchiveMessage.ClickedRestore({ cardId: card.id }))
                  .children("Restore")
              )
            ))
          : model.error !== null
          ? h.div.attr("role", "alert").children(
            h.p(`archive error: ${model.error}`),
            h.button
              .attrs({ [testid]: "retry-archive", type: "button" })
              .disabled(model.loading)
              .on("click", ArchiveMessage.ClickedRetry())
              .children("Retry")
          )
          : h.p.attr("aria-busy", "true").children("loading archive")
      )
    )
  }
})

export const ArchivePage = ArchivePageNoDeps.pipe(
  Component.provide(Layer.mergeAll(LoadArchive.layer, RestoreCard.layer).pipe(Layer.provide(Api.layer)))
)
