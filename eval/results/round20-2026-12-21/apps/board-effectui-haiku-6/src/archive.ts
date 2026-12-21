import { Effect, Layer, Schema, Stream } from "effect"
import { Command, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { fetchArchived, restoreCard } from "./api.js"
import { call, insertAt, Status } from "./shared"

const Row = Schema.Struct({ key: Schema.String, id: Schema.Number, title: Schema.String })
type Row = typeof Row.Type

const ArchiveModel = Schema.Struct({
  status: Status,
  error: Schema.NullOr(Schema.String),
  rows: Schema.Array(Row),
  restoreError: Schema.NullOr(Schema.String)
})

const ArchiveMessage = UiSchema.TaggedEnum({
  LoadedArchive: { cards: Schema.Array(Schema.Struct({ id: Schema.Number, title: Schema.String })) },
  FailedLoadArchive: { reason: Schema.String },
  ClickedRestore: { id: Schema.Number },
  AcceptedRestore: {},
  FailedRestore: { row: Row, index: Schema.Number, reason: Schema.String }
})

export class RestoreCard extends Command.Service<RestoreCard>()("archive/RestoreCard", {
  args: { row: Row, index: Schema.Number },
  success: ArchiveMessage
}) {
  static readonly layer = this.toLayer(({ row, index }) =>
    call(() => restoreCard(row.id)).pipe(Effect.match({
      onSuccess: () => ArchiveMessage.AcceptedRestore(),
      onFailure: (reason) => ArchiveMessage.FailedRestore({ row, index, reason })
    })))
}

/** Every Command the archive issues. The root component provides it. */
export const ArchiveLayers = Layer.mergeAll(RestoreCard.layer)

/** Opening the page loads the list; leaving the page discards it. */
const loadArchive = Stream.fromEffect(
  call(() => fetchArchived()).pipe(Effect.match({
    onSuccess: (cards) => ArchiveMessage.LoadedArchive({ cards }),
    onFailure: (reason) => ArchiveMessage.FailedLoadArchive({ reason })
  }))
)

export const Archive = Html.component({
  name: "Archive",
  model: ArchiveModel,
  message: ArchiveMessage
}).make({
  init: () => ({ status: "loading" as const, error: null, rows: [], restoreError: null }),
  subscriptions: ({ model }) => [
    model.status === "loading" ? Subscription.make("archive", loadArchive) : false
  ],
  update: {
    LoadedArchive: ($, { cards }) => {
      if ($.model.status !== "loading") return $.model
      return $.evolve({
        status: "loaded",
        error: null,
        rows: cards.map((c) => ({ key: `a-${c.id}`, id: c.id, title: c.title }))
      })
    },
    FailedLoadArchive: ($, { reason }) => {
      if ($.model.status !== "loading") return $.model
      return $.evolve({ status: "failed", error: reason })
    },
    ClickedRestore: ($, { id }) => {
      const m = $.model
      const index = m.rows.findIndex((r) => r.id === id)
      if (index < 0) return m
      const row = m.rows[index]!
      return $.set({
        ...m,
        rows: m.rows.filter((_, i) => i !== index),
        restoreError: null
      }).run(RestoreCard.make({ row, index }))
    },
    AcceptedRestore: ($) => $.model,
    FailedRestore: ($, { row, index, reason }) => {
      const m = $.model
      return $.set({ ...m, rows: insertAt(m.rows, index, row), restoreError: reason })
    }
  },
  view: (h, m) =>
    h.div.attr("data-testid", "archive-page").children(
      h.section.attr("data-testid", "archived").children(
        m.status === "loading" && h.p("loading archive"),
        m.status === "failed" && h.p(`archive error: ${m.error ?? ""}`),
        m.status === "loaded" && h.ul.children(
          m.rows.map((row) =>
            h.li.key(row.key).children(
              h.span.attr("data-testid", "archived-card").children(`#${row.id} ${row.title}`),
              h.button.attr("data-testid", "restore")
                .on("click", ArchiveMessage.ClickedRestore({ id: row.id }))
                .children("Restore")
            )
          )
        )
      ),
      m.restoreError !== null && h.p.attr("role", "alert").children(`restore error: ${m.restoreError}`)
    )
})
