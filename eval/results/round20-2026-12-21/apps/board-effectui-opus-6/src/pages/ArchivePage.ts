import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Board } from "../board/Board.ts"
import { Archived } from "../domain/Board.ts"
import { LoadStatus } from "../domain/BoardState.ts"

export const ArchivePageMessage = UiSchema.TaggedEnum({
  ClickedRestore: { id: Schema.Number },
  LoadedArchive: { gen: Schema.Number, cards: Schema.Array(Archived) },
  FailedLoadArchive: { gen: Schema.Number, message: Schema.String },
  SucceededRestoreCard: { opId: Schema.Number },
  FailedRestoreCard: { opId: Schema.Number, message: Schema.String }
})

class FetchArchived extends Command.Service<FetchArchived>()("board/FetchArchived", {
  args: { gen: Schema.Number },
  success: ArchivePageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const board = yield* Board
    return ({ gen }) =>
      board.fetchArchived.pipe(Effect.match({
        onSuccess: (cards) => ArchivePageMessage.LoadedArchive({ gen, cards }),
        onFailure: ({ message }) => ArchivePageMessage.FailedLoadArchive({ gen, message })
      }))
  }))
}

class RestoreCard extends Command.Service<RestoreCard>()("board/RestoreCard", {
  args: { opId: Schema.Number, id: Schema.Number },
  success: ArchivePageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const board = yield* Board
    return ({ id, opId }) =>
      board.restoreCard(id).pipe(Effect.match({
        onSuccess: () => ArchivePageMessage.SucceededRestoreCard({ opId }),
        onFailure: ({ message }) => ArchivePageMessage.FailedRestoreCard({ opId, message })
      }))
  }))
}

const Restore = Schema.Struct({ opId: Schema.Number, id: Schema.Number })

const ArchivePageModel = Schema.Struct({
  status: LoadStatus,
  error: Schema.String,
  // What the server last said; restores still out are hidden over it.
  cards: Schema.Array(Archived),
  gen: Schema.Number,
  restoring: Schema.Array(Restore),
  seq: Schema.Number,
  restoreError: Schema.NullOr(Schema.String),
  reload: Schema.Boolean
})
type ArchivePageModel = typeof ArchivePageModel.Type

/** Once no restore is out, reloads the list (others share the archive). */
const reloadIfQuiet = (model: ArchivePageModel) => {
  if (model.restoring.length > 0 || !model.reload || model.status !== "ready") return { model, reload: null }
  const gen = model.seq
  return { model: { ...model, seq: gen + 1, gen, reload: false }, reload: FetchArchived.make({ gen }) }
}

export const ArchivePageNoDeps = Html.component({
  name: "ArchivePage",
  model: ArchivePageModel,
  message: ArchivePageMessage
}).make({
  init: ($) =>
    $.set({
      status: "loading",
      error: "",
      cards: [],
      gen: 0,
      restoring: [],
      seq: 1,
      restoreError: null,
      reload: false
    }).run(FetchArchived.make({ gen: 0 })),
  update: {
    LoadedArchive: ($, { cards, gen }) =>
      gen !== $.model.gen ? $.model : $.evolve({ status: "ready", error: "", cards }),
    FailedLoadArchive: ($, { gen, message }) =>
      gen !== $.model.gen || $.model.status !== "loading" ? $.model : $.evolve({ status: "error", error: message }),
    ClickedRestore: ($, { id }) => {
      if ($.model.restoring.some((r) => r.id === id)) return $.model
      const opId = $.model.seq
      return $.evolve({
        seq: opId + 1,
        restoring: (rs) => [...rs, { opId, id }],
        restoreError: null
      }).run(RestoreCard.make({ opId, id }))
    },
    SucceededRestoreCard: ($, { opId }) => {
      const restore = $.model.restoring.find((r) => r.opId === opId)
      if (restore === undefined) return $.model
      const { model, reload } = reloadIfQuiet({
        ...$.model,
        cards: $.model.cards.filter((c) => c.id !== restore.id),
        restoring: $.model.restoring.filter((r) => r.opId !== opId),
        // A fetch sent before this restore landed may still list the card.
        gen: $.model.status === "ready" ? $.model.seq : $.model.gen,
        seq: $.model.seq + 1,
        reload: true
      })
      return reload === null ? $.set(model) : $.set(model).run(reload)
    },
    FailedRestoreCard: ($, { message, opId }) => {
      if (!$.model.restoring.some((r) => r.opId === opId)) return $.model
      const { model, reload } = reloadIfQuiet({
        ...$.model,
        restoring: $.model.restoring.filter((r) => r.opId !== opId),
        restoreError: message,
        reload: true
      })
      return reload === null ? $.set(model) : $.set(model).run(reload)
    }
  },
  view: (h, model) => {
    const hidden = new Set(model.restoring.map((r) => r.id))
    const shown = model.cards.filter((c) => !hidden.has(c.id))
    return h.div.class("archive-page").children(
      model.restoreError !== null &&
        h.p.attrs({ "data-testid": "restore-error", role: "alert" }).children(`restore error: ${model.restoreError}`),
      h.section.attrs({ "data-testid": "archived", "aria-label": "Archived cards" }).children(
        model.status === "loading" && h.p.attr("role", "status").children("loading archive"),
        model.status === "error" && h.p.attr("role", "alert").children(`archive error: ${model.error}`),
        model.status === "ready" && h.ul.children(shown.map((card) =>
          h.li.key(String(card.id)).children(
            h.span.attr("data-testid", "archived-card").children(`#${card.id} ${card.title}`),
            h.button.attrs({ type: "button", "data-testid": "restore", "aria-label": `Restore #${card.id}` })
              .on("click", ArchivePageMessage.ClickedRestore({ id: card.id }))
              .children("Restore")
          )
        ))
      )
    )
  }
})

export const ArchivePage = ArchivePageNoDeps.pipe(
  Component.provide(Layer.mergeAll(FetchArchived.layer, RestoreCard.layer).pipe(Layer.provide(Board.layer)))
)
