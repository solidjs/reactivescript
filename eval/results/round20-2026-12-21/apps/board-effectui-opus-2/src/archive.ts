import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Archived, BoardApi } from "./backend.ts"

// The archive as the server last said, with the restores the user started
// laid over it. A declined restore is dropped, so its row comes back where it
// was; an accepted one is folded into the list once every restore before it
// has settled.
const ListState = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { message: Schema.String },
  Ready: { cards: Schema.Array(Archived) }
})

const Restore = Schema.Struct({ opId: Schema.Number, cardId: Schema.Number, confirmed: Schema.Boolean })
type Restore = typeof Restore.Type

const ArchiveModel = Schema.Struct({
  list: ListState,
  req: Schema.Number,
  ops: Schema.Array(Restore),
  nextOp: Schema.Number,
  epoch: Schema.Number,
  restoreError: Schema.NullOr(Schema.String)
})
type ArchiveModel = typeof ArchiveModel.Type

export const ArchiveMessage = UiSchema.TaggedEnum({
  SucceededFetchArchived: { req: Schema.Number, epoch: Schema.Number, cards: Schema.Array(Archived) },
  FailedFetchArchived: { req: Schema.Number, message: Schema.String },
  ClickedRetry: {},
  ClickedRestore: { cardId: Schema.Number },
  SucceededRestoreCard: { opId: Schema.Number },
  FailedRestoreCard: { opId: Schema.Number, message: Schema.String }
})

class FetchArchived extends Command.Service<FetchArchived>()("archive/FetchArchived", {
  args: { req: Schema.Number, epoch: Schema.Number },
  success: ArchiveMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ req, epoch }) =>
      api.fetchArchived().pipe(Effect.match({
        onSuccess: (cards) => ArchiveMessage.SucceededFetchArchived({ req, epoch, cards }),
        onFailure: (message) => ArchiveMessage.FailedFetchArchived({ req, message })
      }))
  }))
}

class RestoreCard extends Command.Service<RestoreCard>()("archive/RestoreCard", {
  args: { opId: Schema.Number, cardId: Schema.Number },
  success: ArchiveMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ opId, cardId }) =>
      api.restoreCard(cardId).pipe(Effect.match({
        onSuccess: () => ArchiveMessage.SucceededRestoreCard({ opId }),
        onFailure: (message) => ArchiveMessage.FailedRestoreCard({ opId, message })
      }))
  }))
}

const collapse = (m: ArchiveModel): ArchiveModel => {
  let n = 0
  while (n < m.ops.length && m.ops[n]!.confirmed) n++
  if (n === 0) return m
  const gone = new Set(m.ops.slice(0, n).map((op) => op.cardId))
  const list = m.list._tag === "Ready"
    ? ListState.Ready({ cards: m.list.cards.filter((card) => !gone.has(card.id)) })
    : m.list
  return { ...m, list, ops: m.ops.slice(n) }
}

/** After a restore settles: once none is out, ask for the archive again. */
const settle = (m0: ArchiveModel) => {
  const m = collapse(m0)
  if (m.ops.length > 0 || m.list._tag !== "Ready") return { model: m, commands: [] as Array<ReturnType<typeof FetchArchived.make>> }
  const req = m.req + 1
  return { model: { ...m, req }, commands: [FetchArchived.make({ req, epoch: m.epoch })] }
}

export const ArchiveNoDeps = Html.component({
  name: "ArchivePage",
  model: ArchiveModel,
  message: ArchiveMessage
}).make({
  init: ($) =>
    $.set({ list: ListState.Loading(), req: 1, ops: [], nextOp: 1, epoch: 0, restoreError: null })
      .run(FetchArchived.make({ req: 1, epoch: 0 })),
  update: {
    SucceededFetchArchived: ($, { req, epoch, cards }) => {
      const m = $.model
      if (req !== m.req) return m
      if (m.list._tag === "Ready" && epoch !== m.epoch) return m
      return $.set({ ...m, list: ListState.Ready({ cards }) })
    },
    FailedFetchArchived: ($, { req, message }) => {
      const m = $.model
      if (req !== m.req || m.list._tag === "Ready") return m
      return $.set({ ...m, list: ListState.Failed({ message }) })
    },
    ClickedRetry: ($) => {
      const m = $.model
      if (m.list._tag !== "Failed") return m
      const req = m.req + 1
      return $.set({ ...m, list: ListState.Loading(), req }).run(FetchArchived.make({ req, epoch: m.epoch }))
    },
    ClickedRestore: ($, { cardId }) => {
      const m = $.model
      if (m.list._tag !== "Ready" || m.ops.some((op) => op.cardId === cardId)) return m
      const opId = m.nextOp
      return $.set({
        ...m,
        nextOp: opId + 1,
        restoreError: null,
        ops: [...m.ops, { opId, cardId, confirmed: false }]
      }).run(RestoreCard.make({ opId, cardId }))
    },
    SucceededRestoreCard: ($, { opId }) => {
      const m = $.model
      if (!m.ops.some((op) => op.opId === opId)) return m
      const next = settle({
        ...m,
        epoch: m.epoch + 1,
        ops: m.ops.map((op) => (op.opId === opId ? { ...op, confirmed: true } : op))
      })
      return $.set(next.model).run(...next.commands)
    },
    FailedRestoreCard: ($, { opId, message }) => {
      const m = $.model
      if (!m.ops.some((op) => op.opId === opId)) return m
      const next = settle({ ...m, restoreError: message, ops: m.ops.filter((op) => op.opId !== opId) })
      return $.set(next.model).run(...next.commands)
    }
  },
  view: (h, model) => {
    const hidden = new Set(model.ops.map((op) => op.cardId))
    return h.section.class("archive-page").children(
      h.h2("Archive"),
      model.restoreError !== null &&
        h.p.attrs({ role: "alert", "data-testid": "restore-error" }).class("error").children(`restore error: ${model.restoreError}`),
      h.div.attr("data-testid", "archived").children(
        ListState.match(model.list, {
          Loading: () => h.p.class("muted").children("loading archive"),
          Failed: ({ message }) =>
            h.div.attr("role", "alert").children(
              h.p.class("error").children(`archive error: ${message}`),
              h.button.attrs({ type: "button", "data-testid": "retry-archive" })
                .on("click", ArchiveMessage.ClickedRetry())
                .children("Retry")
            ),
          Ready: ({ cards }) => {
            const rows = cards.filter((card) => !hidden.has(card.id))
            return rows.length === 0
              ? h.p.class("muted").children("nothing archived")
              : h.ul.class("cards").children(
                rows.map((card) =>
                  h.li.key(`a-${card.id}`).class("row").children(
                    h.span.attr("data-testid", "archived-card").class("card").children(`#${card.id} ${card.title}`),
                    h.button
                      .attrs({ type: "button", "data-testid": "restore" })
                      .on("click", ArchiveMessage.ClickedRestore({ cardId: card.id }))
                      .children("Restore")
                  )
                )
              )
          }
        })
      )
    )
  }
})

export const ArchivePage = ArchiveNoDeps.pipe(
  Component.provide(Layer.mergeAll(FetchArchived.layer, RestoreCard.layer).pipe(Layer.provide(BoardApi.layer)))
)
