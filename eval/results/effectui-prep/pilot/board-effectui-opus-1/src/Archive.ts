import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as Api from "./api.js"
import { ApiError, type ArchivedCard, call, GetArchived, GetColumn } from "./domain.ts"

export const ArchiveMessage = UiSchema.TaggedEnum({
  ClickedRestore: { id: Schema.Number },
  SucceededRestoreCard: {},
  FailedRestoreCard: { reason: Schema.String },
  ClickedRetry: {}
})

// The row leaves the list at once; a declined restore drops the patch and the
// row is back where it was.
class RestoreCard extends Command.Service<RestoreCard>()("archive/RestoreCard", {
  args: { id: Schema.Number },
  success: Schema.Void,
  error: ApiError,
  optimistic: ({ id }) => [
    GetArchived.patch({}, (rows): ReadonlyArray<ArchivedCard> => rows.filter((row) => row.id !== id))
  ],
  invalidates: () => [GetColumn]
}) {
  static readonly layer = this.toLayer(({ id }) =>
    call(() => Api.restoreCard(id)).pipe(Effect.asVoid)
  )
}

class RetryArchive extends Command.Service<RetryArchive>()("archive/RetryArchive", {
  invalidates: () => [GetArchived]
}) {
  static readonly layer = this.toLayer(() => Effect.void)
}

export const ArchiveCommandsLayers = [RestoreCard.layer, RetryArchive.layer] as const

export const ArchiveNoDeps = Html.component({
  name: "Archive",
  model: Schema.Struct({ restoreError: Schema.NullOr(Schema.String) }),
  message: ArchiveMessage,
  queries: { archived: { query: GetArchived, args: () => ({}) } }
}).make({
  init: () => ({ restoreError: null }),
  update: {
    ClickedRestore: ($, { id }) => $.evolve({ restoreError: null }).run(RestoreCard.make({ id }).pipe(Command.match({
        onSuccess: () => ArchiveMessage.SucceededRestoreCard(),
        onFailure: ({ reason }) => ArchiveMessage.FailedRestoreCard({ reason })
      }))),
    SucceededRestoreCard: ($) => $.model,
    FailedRestoreCard: ($, { reason }) => $.evolve({ restoreError: reason }),
    ClickedRetry: ($) => $.run(RetryArchive.make())
  },
  view: (h, model) => {
    const result = h.queries.archived
    const list = AsyncResult.isSuccess(result)
      ? h.ul.attr("data-testid", "archived").children(
        result.value.map((card) =>
          h.li.key(`archived-${card.id}`).children(
            h.span.attr("data-testid", "archived-card").children(`#${card.id} ${card.title}`),
            " ",
            h.button.attrs({ type: "button", "data-testid": "restore" })
              .on("click", ArchiveMessage.ClickedRestore({ id: card.id }))
              .children("Restore")
          )
        )
      )
      : AsyncResult.isFailure(result) && !result.waiting
      ? h.div.attr("data-testid", "archived").children(
        h.span.attr("role", "alert").children(
          `archive error: ${
            Option.match(AsyncResult.error(result), { onNone: () => "something went wrong", onSome: (e) => e.reason })
          }`
        ),
        " ",
        h.button.attrs({ type: "button", "data-testid": "retry-archive" })
          .on("click", ArchiveMessage.ClickedRetry())
          .children("retry")
      )
      : h.div.attrs({ "data-testid": "archived", "aria-busy": "true" }).children("loading archive")
    return h.section.class("archive-page").children(
      h.h2("Archive"),
      model.restoreError !== null &&
        h.p.attrs({ "data-testid": "restore-error", role: "alert" }).children(`restore error: ${model.restoreError}`),
      list
    )
  }
})
