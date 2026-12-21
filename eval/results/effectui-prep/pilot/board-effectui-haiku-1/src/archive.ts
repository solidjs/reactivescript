import { Effect, Layer, Schema, Stream } from "effect"
import { Command, Component, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { fetchArchived, restoreCard } from "./api.js"
import { call, WriteError } from "./shared.js"

const ArchivedRow = Schema.Struct({ id: Schema.Number, title: Schema.String })
type ArchivedRow = typeof ArchivedRow.Type

const ArchiveModel = Schema.Struct({
  status: Schema.Literals(["loading", "loaded", "failed"]),
  seq: Schema.Number,
  error: Schema.NullOr(Schema.String),
  rows: Schema.Array(ArchivedRow),
  restoreError: Schema.NullOr(Schema.String)
})

const ArchiveMessage = UiSchema.TaggedEnum({
  LoadedArchive: { seq: Schema.Number, rows: Schema.Array(ArchivedRow) },
  FailedLoadArchive: { seq: Schema.Number, reason: Schema.String },
  ClickedRestore: { id: Schema.Number },
  FailedRestore: { row: ArchivedRow, index: Schema.Number, reason: Schema.String }
})

class RestoreCard extends Command.Service<RestoreCard>()("archive/RestoreCard", {
  args: { id: Schema.Number },
  error: WriteError
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ id }) =>
    call(() => restoreCard(id)).pipe(Effect.asVoid)))
}

/** The Layers the archive's writes need. The root provides them. */
export const archiveLayers = Layer.mergeAll(RestoreCard.layer)

const loadArchive = (seq: number) =>
  Subscription.make("load-archive", seq, () =>
    Stream.fromEffect(call(() => fetchArchived()).pipe(Effect.match({
      onSuccess: (rows) => ArchiveMessage.LoadedArchive({ seq, rows }),
      onFailure: (error) => ArchiveMessage.FailedLoadArchive({ seq, reason: error.reason })
    }))))

export const Archive = Html.component({
  name: "Archive",
  model: ArchiveModel,
  message: ArchiveMessage
}).make({
  init: () => ({ status: "loading", seq: 1, error: null, rows: [], restoreError: null }),
  subscriptions: ({ model }) => [model.status === "loading" && loadArchive(model.seq)],
  update: {
    LoadedArchive: ($, { seq, rows }) =>
      $.model.seq !== seq ? $.model : $.evolve({ status: "loaded", error: null, rows }),
    FailedLoadArchive: ($, { seq, reason }) =>
      $.model.seq !== seq ? $.model : $.evolve({ status: "failed", error: reason, rows: [] }),
    ClickedRestore: ($, { id }) => {
      const index = $.model.rows.findIndex((row) => row.id === id)
      if (index === -1) return $.model
      const row = $.model.rows[index]
      return $.evolve({
        rows: $.model.rows.filter((r) => r.id !== id),
        restoreError: null
      }).run(
        RestoreCard.make({ id }).pipe(Command.match({
          onSuccess: () => Component.noop,
          onFailure: (error) => ArchiveMessage.FailedRestore({ row, index, reason: error.reason })
        }))
      )
    },
    FailedRestore: ($, { row, index, reason }) => {
      const rows = [...$.model.rows]
      rows.splice(Math.min(index, rows.length), 0, row)
      return $.evolve({ rows, restoreError: reason })
    }
  },
  view: (h, model) =>
    h.section.attr("data-testid", "archive-page").attr("aria-label", "Archive").children(
      h.h2.children("Archive"),
      h.section.attr("data-testid", "archived").children(
        model.status === "loading" && "loading archive",
        model.status === "failed" && h.p.attr("role", "alert").children(`archive error: ${model.error ?? ""}`),
        model.status === "loaded" && h.ul.children(model.rows.map((row) =>
          h.li.key(String(row.id)).children(
            h.span.attr("data-testid", "archived-card").children(`#${row.id} ${row.title}`),
            h.button.attrs({ type: "button", "data-testid": "restore" })
              .on("click", ArchiveMessage.ClickedRestore({ id: row.id }))
              .children("restore")
          )
        ))
      ),
      model.restoreError !== null && h.p.attr("role", "alert").children(`restore error: ${model.restoreError}`)
    )
})
