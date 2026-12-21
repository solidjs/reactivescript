// The help page: searches the help catalogue as the user types and shows the
// picked hit's item.
import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Api, Hit, Item } from "./Api.ts"

export const minQueryLength = 2

export const HelpPageMessage = UiSchema.TaggedEnum({
  UpdatedQuery: { q: Schema.String },
  SucceededSearchHelp: { q: Schema.String, hits: Schema.Array(Hit) },
  FailedSearchHelp: { q: Schema.String, reason: Schema.String },
  ClickedHit: { id: Schema.Number },
  ClickedRetryItem: {},
  SucceededFetchItem: { id: Schema.Number, item: Schema.NullOr(Item) },
  FailedFetchItem: { id: Schema.Number, reason: Schema.String }
})

// A newer search interrupts the one before, so a slow answer for an old
// query never replaces the results for the new one.
class SearchHelp extends Command.Service<SearchHelp>()("help/SearchHelp", {
  args: { q: Schema.String },
  success: HelpPageMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ q }) =>
      api.search(q).pipe(Effect.match({
        onSuccess: (hits) => HelpPageMessage.SucceededSearchHelp({ q, hits }),
        onFailure: ({ reason }) => HelpPageMessage.FailedSearchHelp({ q, reason })
      }))
  }))
}

class FetchItem extends Command.Service<FetchItem>()("help/FetchItem", {
  args: { id: Schema.Number },
  success: HelpPageMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ id }) =>
      api.fetchItem(id).pipe(Effect.match({
        onSuccess: (item) => HelpPageMessage.SucceededFetchItem({ id, item }),
        onFailure: ({ reason }) => HelpPageMessage.FailedFetchItem({ id, reason })
      }))
  }))
}

const ItemState = UiSchema.TaggedEnum({
  Idle: {},
  Loading: {},
  Found: { item: Item },
  Missing: {},
  Failed: { reason: Schema.String }
})

const HelpPageModel = Schema.Struct({
  query: Schema.String,
  // The results on screen and the query they answer.
  results: Schema.NullOr(Schema.Struct({ q: Schema.String, hits: Schema.Array(Hit) })),
  searching: Schema.Boolean,
  searchError: Schema.NullOr(Schema.String),
  selected: Schema.NullOr(Schema.Number),
  item: ItemState
})

export const HelpPageProps = Schema.Struct({
  // Opening a related hit from an issue starts the page with its query and
  // that hit picked. The tab starts it empty.
  initialQuery: Schema.String,
  initialHit: Schema.NullOr(Schema.Number)
})

const HelpPageNoDeps = Html.component({
  name: "HelpPage",
  props: HelpPageProps,
  model: HelpPageModel,
  message: HelpPageMessage
}).make({
  init: ($) => {
    const q = $.props.initialQuery
    const id = $.props.initialHit
    const searching = q.length >= minQueryLength
    const step = $.set({
      query: q,
      results: null,
      searching,
      searchError: null,
      selected: id,
      item: id === null ? ItemState.Idle() : ItemState.Loading()
    })
    const withSearch = searching ? step.run(SearchHelp.make({ q })) : step
    return id === null ? withSearch : withSearch.run(FetchItem.make({ id }))
  },
  update: {
    UpdatedQuery: ($, { q }) =>
      q.length < minQueryLength
        ? $.evolve({ query: q, results: null, searching: false, searchError: null })
          .run(Command.interrupt(SearchHelp))
        : $.evolve({ query: q, searching: true, searchError: null }).run(SearchHelp.make({ q })),
    SucceededSearchHelp: ($, { hits, q }) =>
      q !== $.model.query
        ? $.model
        : $.evolve({ results: { q, hits }, searching: false, searchError: null }),
    FailedSearchHelp: ($, { q, reason }) =>
      q !== $.model.query
        ? $.model
        : $.evolve({ results: null, searching: false, searchError: reason }),
    ClickedHit: ($, { id }) =>
      $.model.selected === id && $.model.item._tag !== "Failed"
        ? $.model
        : $.evolve({ selected: id, item: ItemState.Loading() }).run(FetchItem.make({ id })),
    ClickedRetryItem: ($) => {
      const id = $.model.selected
      return id === null ? $.model : $.evolve({ item: ItemState.Loading() }).run(FetchItem.make({ id }))
    },
    SucceededFetchItem: ($, { id, item }) =>
      id !== $.model.selected
        ? $.model
        : $.evolve({ item: item === null ? ItemState.Missing() : ItemState.Found({ item }) }),
    FailedFetchItem: ($, { id, reason }) =>
      id !== $.model.selected ? $.model : $.evolve({ item: ItemState.Failed({ reason }) })
  },
  view: (h, model) => {
    const q = model.query
    const results = model.results
    return h.section.class("page help-page").attr("aria-label", "Help").children(
      h.h2("Help"),
      h.label.attr("for", "help-query").children("Search help"),
      h.input.id("help-query").attr("type", "search").attr("data-testid", "query").value(q)
        .on("input", ({ value }) => HelpPageMessage.UpdatedQuery({ q: value })),
      h.div.attr("data-testid", "results").attr("aria-live", "polite").attr("aria-busy", model.searching ? "true" : "false")
        .children(
          q.length === 0
            ? null
            : q.length < minQueryLength
            ? h.p(`too short: ${q}`)
            : model.searchError !== null
            ? h.p.attr("role", "alert").children(`search failed: ${model.searchError}`)
            : [
              model.searching && h.p.key("searching").children("searching…"),
              results !== null && h.p.key("count").children(`${results.hits.length} results for ${results.q}`),
              results !== null &&
              h.ul.key("hits").children(
                results.hits.map((hit) =>
                  h.li.key(String(hit.id)).children(
                    h.button.attr("type", "button").attr("data-testid", "hit")
                      .attr("aria-pressed", hit.id === model.selected ? "true" : "false")
                      .on("click", HelpPageMessage.ClickedHit({ id: hit.id }))
                      .children(hit.id === model.selected ? `> ${hit.name}` : hit.name)
                  )
                )
              )
            ]
        ),
      h.div.attr("data-testid", "item").attr("aria-live", "polite").children(
        ItemState.match(model.item, {
          Idle: () => h.p("pick a result"),
          Loading: () => h.p("loading…"),
          Found: ({ item }) => h.article(h.h3(item.name), h.p(item.blurb)),
          Missing: () => h.p(`item ${model.selected ?? ""} not found`),
          Failed: ({ reason }) =>
            h.div.attr("role", "alert").children(
              h.p(`failed: ${reason}`),
              h.button.attr("type", "button").attr("data-testid", "retry-item")
                .on("click", HelpPageMessage.ClickedRetryItem()).children("Retry")
            )
        })
      )
    )
  }
})

export const HelpPage = HelpPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(SearchHelp.layer, FetchItem.layer).pipe(Layer.provide(Api.layer)))
)
