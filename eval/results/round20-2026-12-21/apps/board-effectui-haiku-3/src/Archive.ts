import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as Api from "./api.js"
import { reasonOf } from "./reason.ts"

const ArchivedRow = Schema.Struct({ id: Schema.Number, title: Schema.String })
type ArchivedRow = typeof ArchivedRow.Type

const ApiArchived = Schema.Struct({ id: Schema.Number, title: Schema.String })

const ArchiveModel = Schema.Struct({
  status: Schema.Literals(["loading", "failed", "ready"]),
  error: Schema.String,
  rows: Schema.Array(ArchivedRow),
  restoreError: Schema.NullOr(Schema.String)
})

const ArchiveMessage = UiSchema.TaggedEnum({
  LoadedArchive: { rows: Schema.Array(ApiArchived) },
  FailedLoadArchive: { reason: Schema.String },
  AcceptedRestore: {},
  ClickedRestore: { id: Schema.Number },
  DeclinedRestore: { id: Schema.Number, index: Schema.Number, title: Schema.String, reason: Schema.String }
})
type ArchiveMsg = typeof ArchiveMessage.Type

const attempt = <A>(run: () => Promise<A>) => Effect.tryPromise({ try: run, catch: reasonOf })

export class FetchArchive extends Command.Service<FetchArchive>()("archive/FetchArchive", {
  success: ArchiveMessage
}) {
  static readonly layer = this.toLayer(() =>
    attempt(() => Api.fetchArchived()).pipe(Effect.match({
      onSuccess: (rows) => ArchiveMessage.LoadedArchive({ rows }),
      onFailure: (reason) => ArchiveMessage.FailedLoadArchive({ reason })
    }))
  )
}

export class RestoreCard extends Command.Service<RestoreCard>()("archive/RestoreCard", {
  args: { id: Schema.Number, index: Schema.Number, title: Schema.String },
  success: ArchiveMessage,
  mode: "queue",
  group: ["id"]
}) {
  static readonly layer = this.toLayer(({ id, index, title }) =>
    attempt(() => Api.restoreCard(id)).pipe(Effect.match({
      onSuccess: () => ArchiveMessage.AcceptedRestore(),
      onFailure: (reason) => ArchiveMessage.DeclinedRestore({ id, index, title, reason })
    }))
  )
}

export const Archive = Html.component({
  name: "Archive",
  model: ArchiveModel,
  message: ArchiveMessage
}).make({
  init: ($) =>
    $.set({ status: "loading", error: "", rows: [], restoreError: null }).run(FetchArchive.make()),
  update: {
    LoadedArchive: ($, { rows }) =>
      $.set({ ...$.model, status: "ready", error: "", rows: rows.map(({ id, title }) => ({ id, title })) }),
    FailedLoadArchive: ($, { reason }) =>
      $.set({ ...$.model, status: "failed", error: reason, rows: [] }),
    AcceptedRestore: ($) => $.model,
    ClickedRestore: ($, { id }) => {
      const s = $.model
      const index = s.rows.findIndex((row) => row.id === id)
      if (index < 0) return s
      const title = s.rows[index]!.title
      const rows = s.rows.filter((_, i) => i !== index)
      return $.set({ ...s, rows, restoreError: null }).run(RestoreCard.make({ id, index, title }))
    },
    DeclinedRestore: ($, { id, index, title, reason }) => {
      const s = $.model
      const rows: ReadonlyArray<ArchivedRow> = [
        ...s.rows.slice(0, index),
        { id, title },
        ...s.rows.slice(index)
      ]
      return $.set({ ...s, rows, restoreError: `restore error: ${reason}` })
    }
  },
  view: (h, model) => ArchiveView(h, model)
}).pipe(Component.provide(Layer.mergeAll(FetchArchive.layer, RestoreCard.layer)))

const ArchiveView = (h: Html.H<ArchiveMsg>, model: typeof ArchiveModel.Type) =>
  h.section.attr("data-testid", "archive-page").children(
    h.div.attr("data-testid", "archived").children(
      model.status === "loading" && h.p.children("loading archive"),
      model.status === "failed" && h.p.attr("role", "alert").children(`archive error: ${model.error}`),
      model.status === "ready" && h.ul.children(
        model.rows.map((row) =>
          h.li.key(`archived-${row.id}`).children(
            h.span.attr("data-testid", "archived-card").children(`#${row.id} ${row.title}`),
            h.button.attr("data-testid", "restore").on("click", ArchiveMessage.ClickedRestore({ id: row.id })).children("restore")
          )
        )
      )
    ),
    model.restoreError !== null && h.p.attr("role", "alert").children(model.restoreError)
  )
