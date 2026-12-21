import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Effect, Layer, Schema } from "effect"
import { fetchArchived, restoreCard } from "./api.js"
import { ArchivedCard, reasonOf } from "./domain.ts"

const ArchiveMessage = UiSchema.TaggedEnum({
  SucceededLoadArchive: { cards: Schema.Array(ArchivedCard) },
  FailedLoadArchive: { reason: Schema.String },
  ClickedRestoreCard: { id: Schema.Number },
  SucceededRestoreCard: {},
  FailedRestoreCard: { id: Schema.Number, title: Schema.String, index: Schema.Number, reason: Schema.String }
})

class LoadArchive extends Command.Service<LoadArchive>()("archive/LoadArchive", {
  success: ArchiveMessage
}) {
  static readonly layer = this.toLayer(Effect.succeed(() =>
    Effect.tryPromise({ try: () => fetchArchived(), catch: reasonOf }).pipe(
      Effect.match({
        onSuccess: (cards) => ArchiveMessage.SucceededLoadArchive({ cards }),
        onFailure: (reason) => ArchiveMessage.FailedLoadArchive({ reason })
      })
    )
  ))
}

class RestoreCard extends Command.Service<RestoreCard>()("archive/RestoreCard", {
  args: { id: Schema.Number, title: Schema.String, index: Schema.Number },
  success: ArchiveMessage,
  mode: "queue",
  group: ["id"]
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ id, title, index }) =>
    Effect.tryPromise({ try: () => restoreCard(id), catch: reasonOf }).pipe(
      Effect.match({
        onSuccess: () => ArchiveMessage.SucceededRestoreCard(),
        onFailure: (reason) => ArchiveMessage.FailedRestoreCard({ id, title, index, reason })
      })
    )
  ))
}

const ArchiveModel = Schema.Struct({
  status: Schema.Literals(["loading", "ready", "failed"]),
  error: Schema.NullOr(Schema.String),
  cards: Schema.Array(ArchivedCard),
  restoreError: Schema.NullOr(Schema.String)
})

export const Archive = Html.component({
  name: "Archive",
  model: ArchiveModel,
  message: ArchiveMessage
}).make({
  init: ($) => $.set({ status: "loading", error: null, cards: [], restoreError: null }).run(LoadArchive.make()),
  update: {
    SucceededLoadArchive: ($, { cards }) => $.set({ status: "ready", error: null, cards, restoreError: $.model.restoreError }),
    FailedLoadArchive: ($, { reason }) => $.set({ status: "failed", error: reason, cards: [], restoreError: null }),
    ClickedRestoreCard: ($, { id }) => {
      const index = $.model.cards.findIndex((card) => card.id === id)
      if (index === -1) return $.set($.model)
      const card = $.model.cards[index]!
      return $.set({
        ...$.model,
        cards: $.model.cards.filter((_, i) => i !== index),
        restoreError: null
      }).run(RestoreCard.make({ id, title: card.title, index }))
    },
    SucceededRestoreCard: ($) => $.set($.model),
    FailedRestoreCard: ($, { id, title, index, reason }) => {
      const list = [...$.model.cards]
      if (!list.some((card) => card.id === id)) list.splice(Math.min(index, list.length), 0, { id, title })
      return $.set({ ...$.model, cards: list, restoreError: reason })
    }
  },
  view: (h, model) =>
    h.section.attr("data-testid", "archive-page").children(
      h.h2("Archive"),
      h.div.attr("data-testid", "archived").children(
        model.status === "loading"
          ? h.p("loading archive")
          : model.status === "failed"
          ? h.p.attr("role", "alert").children(`archive error: ${model.error}`)
          : h.ul.children(model.cards.map((card) =>
            h.li.key(String(card.id)).children(
              h.span.attr("data-testid", "archived-card").children(`#${card.id} ${card.title}`),
              h.button.attr("data-testid", "restore")
                .on("click", ArchiveMessage.ClickedRestoreCard({ id: card.id }))
                .children("Restore")
            )
          ))
      ),
      model.restoreError !== null && h.p.attr("role", "alert").children(`restore error: ${model.restoreError}`)
    )
}).pipe(
  Component.provide(Layer.mergeAll(LoadArchive.layer, RestoreCard.layer))
)
