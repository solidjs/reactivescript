import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { BoardApi } from "./BoardApi.ts"

const ArchivedCard = Schema.Struct({ id: Schema.Number, title: Schema.String })

export const ArchiveMessage = UiSchema.TaggedEnum({
  SucceededFetchArchived: { gen: Schema.Number, cards: Schema.Array(ArchivedCard) },
  FailedFetchArchived: { gen: Schema.Number, message: Schema.String },
  ClickedRestore: { id: Schema.Number },
  SucceededRestoreCard: { opId: Schema.Number },
  FailedRestoreCard: { opId: Schema.Number, message: Schema.String }
})

export class FetchArchived extends Command.Service<FetchArchived>()("archive/FetchArchived", {
  args: { gen: Schema.Number },
  success: ArchiveMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ gen }) =>
      api.fetchArchived().pipe(Effect.match({
        onSuccess: (cards) => ArchiveMessage.SucceededFetchArchived({ gen, cards }),
        onFailure: (message) => ArchiveMessage.FailedFetchArchived({ gen, message })
      }))
  }))
}

export class RestoreCard extends Command.Service<RestoreCard>()("archive/RestoreCard", {
  args: { opId: Schema.Number, id: Schema.Number },
  success: ArchiveMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ id, opId }) =>
      api.restoreCard(id).pipe(Effect.match({
        onSuccess: () => ArchiveMessage.SucceededRestoreCard({ opId }),
        onFailure: (message) => ArchiveMessage.FailedRestoreCard({ opId, message })
      }))
  }))
}

const Restore = Schema.Struct({ opId: Schema.Number, id: Schema.Number })

export const ArchiveModel = Schema.Struct({
  status: Schema.Literals(["loading", "failed", "loaded"]),
  message: Schema.String,
  // What the server last said, and the request whose answer it takes.
  cards: Schema.Array(ArchivedCard),
  gen: Schema.Number,
  // Restores still in flight: their rows are off the list until answered.
  restores: Schema.Array(Restore),
  nextOpId: Schema.Number,
  stale: Schema.Boolean,
  restoreError: Schema.NullOr(Schema.String)
})
export type ArchiveModel = typeof ArchiveModel.Type

// Once no restore is in flight, ask for the list again, quietly.
const refresh = (model: ArchiveModel): [ArchiveModel, Array<ReturnType<typeof FetchArchived.make>>] => {
  if (model.restores.length > 0 || !model.stale || model.status !== "loaded") return [model, []]
  const gen = model.gen + 1
  return [{ ...model, gen, stale: false }, [FetchArchived.make({ gen })]]
}

export const ArchiveNoDeps = Html.component({
  name: "Archive",
  model: ArchiveModel,
  message: ArchiveMessage
}).make({
  init: ($) =>
    $.set({
      status: "loading",
      message: "",
      cards: [],
      gen: 0,
      restores: [],
      nextOpId: 1,
      stale: false,
      restoreError: null
    }).run(FetchArchived.make({ gen: 0 })),
  update: {
    SucceededFetchArchived: ($, { cards, gen }) =>
      gen !== $.model.gen ? $.model : $.evolve({ status: "loaded", message: "", cards }),
    FailedFetchArchived: ($, { gen, message }) =>
      gen !== $.model.gen || $.model.status !== "loading" ? $.model : $.evolve({ status: "failed", message }),
    ClickedRestore: ($, { id }) => {
      if ($.model.status !== "loaded" || $.model.restores.some((r) => r.id === id)) return $.model
      const opId = $.model.nextOpId
      return $.evolve({
        restores: (restores) => [...restores, { opId, id }],
        nextOpId: opId + 1,
        restoreError: null
      }).run(RestoreCard.make({ opId, id }))
    },
    SucceededRestoreCard: ($, { opId }) => {
      const restore = $.model.restores.find((r) => r.opId === opId)
      if (restore === undefined) return $.model
      const [next, commands] = refresh({
        ...$.model,
        cards: $.model.cards.filter((card) => card.id !== restore.id),
        // An answer asked before the restore may still list the card.
        gen: $.model.gen + 1,
        restores: $.model.restores.filter((r) => r.opId !== opId),
        stale: true
      })
      return $.set(next).run(...commands)
    },
    FailedRestoreCard: ($, { message, opId }) => {
      if (!$.model.restores.some((r) => r.opId === opId)) return $.model
      const [next, commands] = refresh({
        ...$.model,
        restores: $.model.restores.filter((r) => r.opId !== opId),
        stale: true,
        restoreError: `restore error: ${message}`
      })
      return $.set(next).run(...commands)
    }
  },
  view: (h, model) => {
    const pending = new Set(model.restores.map((r) => r.id))
    return h.div.class("archive-page").children(
      h.section.attr("data-testid", "archived").children(
        model.status === "loading"
          ? h.p("loading archive")
          : model.status === "failed"
          ? h.p.attr("role", "alert").children(`archive error: ${model.message}`)
          : h.ul.children(
            model.cards.filter((card) => !pending.has(card.id)).map((card) =>
              h.li.key(`a${card.id}`).class("archived-row").children(
                h.span.attr("data-testid", "archived-card").children(`#${card.id} ${card.title}`),
                " ",
                h.button.attr("data-testid", "restore").attr("type", "button")
                  .attr("aria-label", `restore #${card.id}`)
                  .on("click", ArchiveMessage.ClickedRestore({ id: card.id })).children("restore")
              )
            )
          )
      ),
      model.restoreError !== null &&
        h.p.attr("role", "alert").attr("data-testid", "restore-error").children(model.restoreError)
    )
  }
})

export const Archive = ArchiveNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(FetchArchived.layer, RestoreCard.layer).pipe(Layer.provide(BoardApi.layer))
  )
)
