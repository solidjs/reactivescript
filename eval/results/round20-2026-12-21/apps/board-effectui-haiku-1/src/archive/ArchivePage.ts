import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as api from "../api.js"
import { attempt } from "../shared.js"

const ArchivedData = Schema.Struct({ id: Schema.Number, title: Schema.String })

const ArchiveRow = Schema.Struct({ key: Schema.String, id: Schema.Number, title: Schema.String })

const ArchiveModel = Schema.Struct({
  status: Schema.Literals(["loading", "error", "ready"]),
  error: Schema.NullOr(Schema.String),
  rows: Schema.Array(ArchiveRow),
  restoreError: Schema.NullOr(Schema.String)
})

const ArchiveMessage = UiSchema.TaggedEnum({
  Settled: {},
  LoadedArchive: { cards: Schema.Array(ArchivedData) },
  FailedArchive: { reason: Schema.String },
  ClickedRestore: { id: Schema.Number },
  FailedRestore: { id: Schema.Number, title: Schema.String, index: Schema.Number, reason: Schema.String }
})

class LoadArchive extends Command.Service<LoadArchive>()("archive/LoadArchive", {
  success: ArchiveMessage
}) {
  static readonly layer = this.toLayer(() =>
    attempt(() => api.fetchArchived()).pipe(Effect.match({
      onSuccess: (cards) => ArchiveMessage.LoadedArchive({ cards }),
      onFailure: (reason) => ArchiveMessage.FailedArchive({ reason })
    }))
  )
}

class RestoreCard extends Command.Service<RestoreCard>()("archive/RestoreCard", {
  args: { id: Schema.Number, title: Schema.String, index: Schema.Number },
  success: ArchiveMessage
}) {
  static readonly layer = this.toLayer(({ id, title, index }) =>
    attempt(() => api.restoreCard(id)).pipe(Effect.match({
      onSuccess: () => ArchiveMessage.Settled(),
      onFailure: (reason) => ArchiveMessage.FailedRestore({ id, title, index, reason })
    }))
  )
}

const ArchivePageComponent = Html.component({
  name: "ArchivePage",
  model: ArchiveModel,
  message: ArchiveMessage
}).make({
  init: ($) =>
    $.set({ status: "loading", error: null, rows: [], restoreError: null }).run(LoadArchive.make()),

  update: {
    Settled: ($) => $.model,

    LoadedArchive: ($, { cards }) =>
      $.set({
        ...$.model,
        status: "ready",
        error: null,
        rows: cards.map((c) => ({ key: `id:${c.id}`, id: c.id, title: c.title }))
      }),

    FailedArchive: ($, { reason }) =>
      $.set({ ...$.model, status: "error", error: reason, rows: [] }),

    ClickedRestore: ($, { id }) => {
      const m = $.model
      const index = m.rows.findIndex((r) => r.id === id)
      if (index === -1) return m
      const row = m.rows[index]!
      return $.set({ ...m, rows: m.rows.filter((r) => r.id !== id), restoreError: null })
        .run(RestoreCard.make({ id, title: row.title, index }))
    },

    FailedRestore: ($, { id, title, index, reason }) => {
      const m = $.model
      const at = Math.max(0, Math.min(index, m.rows.length))
      const rows = m.rows.some((r) => r.id === id)
        ? m.rows
        : [...m.rows.slice(0, at), { key: `id:${id}`, id, title }, ...m.rows.slice(at)]
      return $.set({ ...m, rows, restoreError: `restore error: ${reason}` })
    }
  },

  view: (h, m) =>
    h.section.attrs({ "data-testid": "archive-page" }).children(
      h.h2.children("Archive"),
      h.section.attrs({ "data-testid": "archived" }).children(
        m.status === "loading" && h.p.children("loading archive"),
        m.status === "error" && h.p.attrs({ role: "alert" }).children(`archive error: ${m.error}`),
        m.status === "ready" && h.ul.attrs({ style: "list-style:none;padding:0" }).children(
          m.rows.map((row) =>
            h.li.key(row.key).attrs({ style: "display:flex;gap:0.25rem;align-items:center" }).children(
              h.span.attrs({ "data-testid": "archived-card" }).children(`#${row.id} ${row.title}`),
              h.button.attrs({ "data-testid": "restore", type: "button" })
                .on("click", ArchiveMessage.ClickedRestore({ id: row.id }))
                .children("restore")
            )
          )
        )
      ),
      m.restoreError !== null && h.p.attrs({ "data-testid": "restore-error", role: "alert" }).children(m.restoreError)
    )
}).pipe(Component.provide(Layer.mergeAll(LoadArchive.layer, RestoreCard.layer)))

export const ArchivePage = ArchivePageComponent
