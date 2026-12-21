import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { BoardApi } from "../services/BoardApi.ts"

const Archived = Schema.Struct({ id: Schema.Number, title: Schema.String })

const ArchiveList = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { message: Schema.String },
  Loaded: { cards: Schema.Array(Archived) }
})

const ArchiveModel = Schema.Struct({
  list: ArchiveList,
  /** Cards whose restore the server hasn't answered yet: hidden meanwhile. */
  restoring: Schema.Array(Schema.Number),
  restoreError: Schema.NullOr(Schema.String)
})

export const ArchiveMessage = UiSchema.TaggedEnum({
  SucceededFetchArchived: { cards: Schema.Array(Archived) },
  FailedFetchArchived: { reason: Schema.String },
  ClickedRestore: { id: Schema.Number },
  SucceededRestoreCard: { id: Schema.Number },
  FailedRestoreCard: { id: Schema.Number, reason: Schema.String }
})

class FetchArchived extends Command.Service<FetchArchived>()("archive/FetchArchived", {
  success: ArchiveMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return () =>
      api.fetchArchived().pipe(Effect.match({
        onSuccess: (cards) => ArchiveMessage.SucceededFetchArchived({ cards }),
        onFailure: ({ message }) => ArchiveMessage.FailedFetchArchived({ reason: message })
      }))
  }))
}

class RestoreCard extends Command.Service<RestoreCard>()("archive/RestoreCard", {
  args: { id: Schema.Number },
  success: ArchiveMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ id }) =>
      api.restoreCard(id).pipe(Effect.match({
        onSuccess: () => ArchiveMessage.SucceededRestoreCard({ id }),
        onFailure: ({ message }) => ArchiveMessage.FailedRestoreCard({ id, reason: message })
      }))
  }))
}

const without = (ids: ReadonlyArray<number>, id: number) => {
  const index = ids.indexOf(id)
  return index < 0 ? ids : [...ids.slice(0, index), ...ids.slice(index + 1)]
}

export const ArchiveNoDeps = Html.component({
  name: "Archive",
  model: ArchiveModel,
  message: ArchiveMessage
}).make({
  init: ($) => $.set({ list: ArchiveList.Loading(), restoring: [], restoreError: null }).run(FetchArchived.make()),
  update: {
    SucceededFetchArchived: ($, { cards }) => $.evolve({ list: ArchiveList.Loaded({ cards }) }),
    FailedFetchArchived: ($, { reason }) => $.evolve({ list: ArchiveList.Failed({ message: reason }) }),
    ClickedRestore: ($, { id }) =>
      $.model.restoring.includes(id) ? $.model : $.evolve({
        restoring: (ids) => [...ids, id],
        restoreError: null
      }).run(RestoreCard.make({ id })),
    SucceededRestoreCard: ($, { id }) =>
      $.evolve({
        restoring: (ids) => without(ids, id),
        list: (list) =>
          list._tag === "Loaded" ? ArchiveList.Loaded({ cards: list.cards.filter((card) => card.id !== id) }) : list
      }),
    FailedRestoreCard: ($, { id, reason }) =>
      $.evolve({ restoring: (ids) => without(ids, id), restoreError: `restore error: ${reason}` })
  },
  view: (h, model) =>
    h.section.class("archive-page").children(
      model.restoreError !== null && h.p.attrs({ "data-testid": "restore-error", role: "alert" }).children(model.restoreError),
      h.div.attr("data-testid", "archived").class("archived").children(
        model.list._tag === "Loading" && h.p("loading archive"),
        model.list._tag === "Failed" && h.p.attr("role", "alert").children(`archive error: ${model.list.message}`),
        model.list._tag === "Loaded" && h.ul(
          model.list.cards.filter((card) => !model.restoring.includes(card.id)).map((card) =>
            h.li.key(String(card.id)).children(
              h.span.attr("data-testid", "archived-card").children(`#${card.id} ${card.title}`),
              h.button.attrs({ type: "button", "data-testid": "restore" })
                .on("click", ArchiveMessage.ClickedRestore({ id: card.id }))
                .children("restore")
            )
          )
        )
      )
    )
})

export const Archive = ArchiveNoDeps.pipe(
  Component.provide(Layer.mergeAll(FetchArchived.layer, RestoreCard.layer).pipe(Layer.provide(BoardApi.layer)))
)
