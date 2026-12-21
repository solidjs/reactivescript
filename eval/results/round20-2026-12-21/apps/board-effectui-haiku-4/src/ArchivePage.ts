import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ArchivedData, BoardApi } from "./BoardApi.ts"

const ArchiveMessage = UiSchema.TaggedEnum({
  LoadedArchive: { rows: Schema.Array(ArchivedData) },
  FailedLoadArchive: { reason: Schema.String },
  ClickedRestore: { id: Schema.Number },
  SucceededRestoreCard: {},
  FailedRestoreCard: { id: Schema.Number, title: Schema.String, index: Schema.Number, reason: Schema.String }
})

class LoadArchive extends Command.Service<LoadArchive>()("sprint/LoadArchive", {
  success: ArchiveMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return () =>
      api.fetchArchived().pipe(Effect.match({
        onSuccess: (rows) => ArchiveMessage.LoadedArchive({ rows }),
        onFailure: (reason) => ArchiveMessage.FailedLoadArchive({ reason })
      }))
  }))
}

class RestoreCard extends Command.Service<RestoreCard>()("sprint/RestoreCard", {
  args: { id: Schema.Number, title: Schema.String, index: Schema.Number },
  success: ArchiveMessage,
  mode: "queue",
  group: ["id"]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ id, title, index }) =>
      api.restoreCard(id).pipe(Effect.match({
        onSuccess: () => ArchiveMessage.SucceededRestoreCard(),
        onFailure: (reason) => ArchiveMessage.FailedRestoreCard({ id, title, index, reason })
      }))
  }))
}

type Row = typeof ArchivedData.Type
const ArchiveModel = Schema.Struct({
  state: Schema.Literals(["loading", "loaded", "failed"]),
  reason: Schema.NullOr(Schema.String),
  rows: Schema.Array(ArchivedData),
  restoreError: Schema.NullOr(Schema.String)
})
type Model = typeof ArchiveModel.Type

const ArchivePageNoDeps = Html.component({
  name: "ArchivePage",
  model: ArchiveModel,
  message: ArchiveMessage
}).make({
  init: ($) =>
    $.set({ state: "loading", reason: null, rows: [], restoreError: null }).run(LoadArchive.make()),
  update: {
    LoadedArchive: ($, { rows }) => ({ state: "loaded", reason: null, rows: [...rows], restoreError: null }),
    FailedLoadArchive: ($, { reason }) => ({ ...$.model, state: "failed", reason }),
    ClickedRestore: ($, { id }) => {
      const m = $.model
      const index = m.rows.findIndex((row) => row.id === id)
      if (index < 0) return m
      const row = m.rows[index] as Row
      const next: Model = { ...m, rows: m.rows.filter((r) => r.id !== id), restoreError: null }
      return $.set(next).run(RestoreCard.make({ id, title: row.title, index }))
    },
    SucceededRestoreCard: ($) => $.model,
    FailedRestoreCard: ($, { id, title, index, reason }) => {
      const m = $.model
      const rows = [...m.rows]
      rows.splice(Math.max(0, Math.min(index, rows.length)), 0, { id, title })
      return { ...m, rows, restoreError: `restore error: ${reason}` }
    }
  },
  view: (h, m) =>
    h.div.children(
      h.section.attr("data-testid", "archived").children(
        m.state === "loading" && h.p.children("loading archive"),
        m.state === "failed" && h.p.attr("role", "alert").children(`archive error: ${m.reason ?? ""}`),
        m.state === "loaded" && h.ul.children(
          m.rows.map((row) =>
            h.li.key(String(row.id)).children(
              h.span.attr("data-testid", "archived-card").children(`#${row.id} ${row.title}`),
              h.button.attr("data-testid", "restore")
                .on("click", ArchiveMessage.ClickedRestore({ id: row.id }))
                .children("restore")
            )
          )
        )
      ),
      m.restoreError !== null && h.p.attr("role", "alert").children(m.restoreError)
    )
})

export const ArchivePage = ArchivePageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(LoadArchive.layer, RestoreCard.layer).pipe(Layer.provide(BoardApi.layer))
  )
)
