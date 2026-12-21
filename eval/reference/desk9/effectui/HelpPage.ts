import { Effect, Layer, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Query, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { GetItem, Search } from "./server.ts"
import { shown, valueOf } from "./shown.ts"

const Msg = UiSchema.TaggedEnum({
  UpdatedQuery: { value: Schema.String },
  ClickedHit: { id: Schema.Number },
  ClickedRetryItem: {}
})

class RetryItem extends Command.Service<RetryItem>()("help/RetryItem", {
  args: { id: Schema.Number },
  invalidates: ({ id }) => [GetItem.entry({ id })]
}) {
  static readonly layer = this.toLayer(() => Effect.void)
}

// Opens on `query` with `selected` chosen: both empty from the tab; a related hit opens it on its issue's title.
const HelpPageNoDeps = Html.component({
  name: "HelpPage",
  props: Schema.Struct({ query: Schema.String, selected: Schema.NullOr(Schema.Number) }),
  model: Schema.Struct({ query: Schema.String, selected: Schema.NullOr(Schema.Number) }),
  message: Msg,
  queries: {
    // results already on screen stay (marked waiting) until the new ones replace them
    results: { query: Search, args: ({ model }) => (model.query.length < 2 ? undefined : { q: model.query }) },
    item: { query: GetItem, args: ({ model }) => (model.selected === null ? undefined : { id: model.selected }), dropPrevious: true }
  }
}).make({
  init: ($) => ({ query: $.props.query, selected: $.props.selected }),
  update: {
    UpdatedQuery: ($, { value }) => $.evolve({ query: value }),
    ClickedHit: ($, { id }) => $.evolve({ selected: id }),
    ClickedRetryItem: ($) => ($.model.selected === null ? $.model : $.run(RetryItem.make({ id: $.model.selected })))
  },
  view: (h, model) => {
    const q = model.query
    const r = h.queries.results
    const hits = valueOf(r)
    const results = q === "" ? null
      : q.length < 2 ? h.section.attr("data-testid", "results").children(h.p(`too short: ${q}`))
      : h.section.attr("data-testid", "results").children(
        (r.waiting || AsyncResult.isInitial(r)) && h.p("searching…"),
        AsyncResult.isFailure(r) && !r.waiting
          ? h.p(`search failed: ${(shown(r) as { error: string }).error}`)
          : hits !== undefined && h.div(
            h.h2(`${hits.length} results for ${q}`),
            h.ul(hits.map((hit) =>
              h.li.key(String(hit.id)).attr("data-testid", "hit").on("click", Msg.ClickedHit({ id: hit.id }))
                .children(`${hit.id === model.selected ? "> " : ""}${hit.name}`)
            ))
          )
      )
    const it = h.queries.item
    const item = model.selected === null
      ? h.p.attr("data-testid", "item").children("pick a result")
      : h.section.attr("data-testid", "item").children(
        AsyncResult.isInitial(it) || it.waiting ? h.p("loading…")
          : AsyncResult.isFailure(it) ? [h.p(`failed: ${(shown(it) as { error: string }).error}`),
            h.button.attr("data-testid", "retry-item").on("click", Msg.ClickedRetryItem()).children("retry")]
          : it.value === null ? h.p(`item ${model.selected} not found`)
          : h.article(h.h3(it.value.name), h.p(it.value.blurb))
      )
    return h.main(
      h.input.attr("data-testid", "query").value(q).on("input", ({ value }) => Msg.UpdatedQuery({ value })),
      results,
      item
    )
  }
})

export const HelpPage = HelpPageNoDeps.pipe(Component.provide(Layer.mergeAll(Search.layer, GetItem.layer, RetryItem.layer, Query.layer())))
