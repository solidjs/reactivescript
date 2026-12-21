import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Archived, BoardApi } from "./BoardApi.ts"

const ArchivePageMessage = UiSchema.TaggedEnum({
  ClickedRestore: { id: Schema.Number },
  SucceededFetchArchived: { seq: Schema.Number, gen: Schema.Number, cards: Schema.Array(Archived) },
  FailedFetchArchived: { seq: Schema.Number, reason: Schema.String },
  SucceededRestoreCard: { id: Schema.Number },
  FailedRestoreCard: { id: Schema.Number, reason: Schema.String }
})
type ArchivePageMessage = typeof ArchivePageMessage.Type

class FetchArchived extends Command.Service<FetchArchived>()("board/FetchArchived", {
  args: { seq: Schema.Number, gen: Schema.Number },
  success: ArchivePageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ seq, gen }) =>
      api.fetchArchived().pipe(Effect.match({
        onSuccess: (cards) => ArchivePageMessage.SucceededFetchArchived({ seq, gen, cards }),
        onFailure: (reason) => ArchivePageMessage.FailedFetchArchived({ seq, reason })
      }))
  }))
}

class RestoreCard extends Command.Service<RestoreCard>()("board/RestoreCard", {
  args: { id: Schema.Number },
  success: ArchivePageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ id }) =>
      api.restoreCard(id).pipe(Effect.match({
        onSuccess: () => ArchivePageMessage.SucceededRestoreCard({ id }),
        onFailure: (reason) => ArchivePageMessage.FailedRestoreCard({ id, reason })
      }))
  }))
}

const ArchivePageModel = Schema.Struct({
  status: Schema.Literals(["loading", "error", "ready"]),
  error: Schema.String,
  // what the server last said
  cards: Schema.Array(Archived),
  // restores not answered yet, hidden from the list meanwhile
  restoring: Schema.Array(Schema.Number),
  restoreError: Schema.NullOr(Schema.String),
  seq: Schema.Number,
  // bumped by each accepted restore; a list asked before it is out of date
  gen: Schema.Number,
  dirty: Schema.Boolean
})
type ArchivePageModel = typeof ArchivePageModel.Type

type Step = { model: ArchivePageModel; fetch: boolean }

// Refresh the list once no restore is out, so it reflects what others did too.
const flush = (model: ArchivePageModel): Step =>
  model.dirty && model.restoring.length === 0 && model.status === "ready"
    ? { model: { ...model, dirty: false, seq: model.seq + 1 }, fetch: true }
    : { model, fetch: false }

const removeOne = (ids: ReadonlyArray<number>, id: number) => {
  const i = ids.indexOf(id)
  return i < 0 ? ids : [...ids.slice(0, i), ...ids.slice(i + 1)]
}

export const ArchivePage = Html.component({
  name: "ArchivePage",
  model: ArchivePageModel,
  message: ArchivePageMessage
}).make({
  init: ($) =>
    $.set({
      status: "loading",
      error: "",
      cards: [],
      restoring: [],
      restoreError: null,
      seq: 1,
      gen: 0,
      dirty: false
    }).run(FetchArchived.make({ seq: 1, gen: 0 })),
  update: {
    ClickedRestore: ($, { id }) => {
      const m = $.model
      if (m.restoring.includes(id) || !m.cards.some((c) => c.id === id)) return m
      return $.set({ ...m, restoring: [...m.restoring, id], restoreError: null }).run(RestoreCard.make({ id }))
    },
    SucceededFetchArchived: ($, { seq, gen, cards }) => {
      const m = $.model
      if (seq !== m.seq) return m
      if (m.status === "ready" && gen !== m.gen) {
        const s = flush({ ...m, dirty: true })
        return s.fetch ? $.set(s.model).run(FetchArchived.make({ seq: s.model.seq, gen: s.model.gen })) : s.model
      }
      return { ...m, status: "ready" as const, error: "", cards }
    },
    FailedFetchArchived: ($, { seq, reason }) => {
      const m = $.model
      if (seq !== m.seq || m.status === "ready") return m
      return { ...m, status: "error" as const, error: reason }
    },
    SucceededRestoreCard: ($, { id }) => {
      const m = $.model
      if (!m.restoring.includes(id)) return m
      const s = flush({
        ...m,
        restoring: removeOne(m.restoring, id),
        cards: m.cards.filter((c) => c.id !== id),
        gen: m.gen + 1,
        dirty: true
      })
      return s.fetch ? $.set(s.model).run(FetchArchived.make({ seq: s.model.seq, gen: s.model.gen })) : s.model
    },
    FailedRestoreCard: ($, { id, reason }) => {
      const m = $.model
      if (!m.restoring.includes(id)) return m
      const s = flush({
        ...m,
        restoring: removeOne(m.restoring, id),
        restoreError: `restore error: ${reason}`,
        dirty: true
      })
      return s.fetch ? $.set(s.model).run(FetchArchived.make({ seq: s.model.seq, gen: s.model.gen })) : s.model
    }
  },
  view: (h, model) =>
    h.section.class("archive-page").children(
      h.h2("Archive"),
      model.restoreError !== null
        ? h.p.attr("role", "alert").attr("data-testid", "restore-error").children(model.restoreError)
        : null,
      h.div.attr("data-testid", "archived").children(
        model.status === "loading"
          ? h.p("loading archive")
          : model.status === "error"
          ? h.p.attr("role", "alert").children(`archive error: ${model.error}`)
          : h.ul.children(
            model.cards
              .filter((c) => !model.restoring.includes(c.id))
              .map((c) =>
                h.li.key(String(c.id)).children(
                  h.span.attr("data-testid", "archived-card").children(`#${c.id} ${c.title}`),
                  " ",
                  h.button.attr("type", "button").attr("data-testid", "restore")
                    .on("click", ArchivePageMessage.ClickedRestore({ id: c.id }))
                    .children("restore")
                )
              )
          )
      )
    )
}).pipe(
  Component.provide(Layer.mergeAll(FetchArchived.layer, RestoreCard.layer).pipe(Layer.provide(BoardApi.layer)))
)
