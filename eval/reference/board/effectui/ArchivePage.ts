import { Effect, Layer, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Query, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as api from "./api.js"
import { call, GetArchived } from "./server.ts"

const ArchiveMessage = UiSchema.TaggedEnum({
  ClickedRestore: { id: Schema.Number },
  Settled: {},
  FailedRestore: { reason: Schema.String }
})

// The row leaves the list at once; accepted or declined, the list is asked again.
class RestoreCard extends Command.Service<RestoreCard>()("archive/RestoreCard", {
  args: { id: Schema.Number },
  success: ArchiveMessage,
  optimistic: ({ id }) => [GetArchived.patch({}, (rows) => rows.filter((r) => r.id !== id))]
}) {
  static readonly layer = this.toLayer(({ id }) =>
    call(() => api.restoreCard(id)).pipe(Effect.match({
      onSuccess: () => ArchiveMessage.Settled(),
      onFailure: (reason) => ArchiveMessage.FailedRestore({ reason })
    }))
  )
}

const ArchivePageNoDeps = Html.component({
  name: "ArchivePage",
  model: Schema.Struct({ restoreError: Schema.NullOr(Schema.String) }),
  message: ArchiveMessage,
  queries: { archived: { query: GetArchived, args: () => ({}) } }
}).make({
  init: () => ({ restoreError: null }),
  update: {
    ClickedRestore: ($, { id }) => $.evolve({ restoreError: null }).run(RestoreCard.make({ id })),
    Settled: ($) => $.model,
    FailedRestore: ($, { reason }) => $.evolve({ restoreError: reason })
  },
  view: (h, model) => {
    const r = h.queries.archived
    const rows = Option.getOrUndefined(AsyncResult.value(r))
    return h.section(
      h.div.attr("data-testid", "archived").children(
        rows !== undefined
          ? h.ul(rows.map((a) =>
            h.li.key(String(a.id)).children(
              h.span.attr("data-testid", "archived-card").children(`#${a.id} ${a.title}`),
              h.button.attr("data-testid", "restore").on("click", ArchiveMessage.ClickedRestore({ id: a.id })).children("restore")
            )
          ))
          : AsyncResult.isFailure(r) && !r.waiting
          ? h.p(`archive error: ${Option.getOrElse(AsyncResult.error(r), () => "failed")}`)
          : h.p("loading archive")
      ),
      model.restoreError !== null && h.p.attr("data-testid", "restore-error").children(`restore error: ${model.restoreError}`)
    )
  }
})

export const ArchivePage = ArchivePageNoDeps.pipe(
  Component.provide(Layer.mergeAll(GetArchived.layer, RestoreCard.layer, Query.layer()))
)
