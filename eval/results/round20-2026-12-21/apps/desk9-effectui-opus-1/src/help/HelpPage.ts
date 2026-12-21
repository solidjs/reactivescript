import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Api, Hit, Item } from "../Api.ts"

export const HelpPageMessage = UiSchema.TaggedEnum({
  UpdatedQuery: { query: Schema.String },
  SucceededSearch: { q: Schema.String, hits: Schema.Array(Hit) },
  FailedSearch: { q: Schema.String, reason: Schema.String },
  ClickedHit: { id: Schema.Number },
  SucceededFetchItem: { id: Schema.Number, item: Schema.NullOr(Item) },
  FailedFetchItem: { id: Schema.Number, reason: Schema.String },
  ClickedRetryItem: {}
})
export type HelpPageMessage = typeof HelpPageMessage.Type

const ItemState = UiSchema.TaggedEnum({
  Idle: {},
  Loading: {},
  Failed: { reason: Schema.String },
  Missing: {},
  Loaded: { item: Item }
})

const Results = Schema.Struct({ q: Schema.String, hits: Schema.Array(Hit) })

export const HelpPageModel = Schema.Struct({
  query: Schema.String,
  // The results on screen, for the query they answer.
  results: Schema.NullOr(Results),
  searching: Schema.Boolean,
  searchError: Schema.NullOr(Schema.String),
  selected: Schema.NullOr(Schema.Number),
  item: ItemState
})
export type HelpPageModel = typeof HelpPageModel.Type

export const HelpPageProps = Schema.Struct({
  // Where the page starts: empty from its tab, or a query, its hits and a
  // picked hit when opened from an issue's related help.
  initialQuery: Schema.String,
  initialHits: Schema.NullOr(Schema.Array(Hit)),
  initialSelected: Schema.NullOr(Schema.Number)
})

export const minQueryLength = 2

// Each new query cuts the search before it.
class SearchHelp extends Command.Service<SearchHelp>()("help/SearchHelp", {
  args: { q: Schema.String },
  success: HelpPageMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ q }) =>
      api.search(q).pipe(Effect.match({
        onSuccess: (hits) => HelpPageMessage.SucceededSearch({ q, hits }),
        onFailure: ({ message }) => HelpPageMessage.FailedSearch({ q, reason: message })
      }))
  }))
}

class FetchHelpItem extends Command.Service<FetchHelpItem>()("help/FetchHelpItem", {
  args: { id: Schema.Number },
  success: HelpPageMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ id }) =>
      api.fetchItem(id).pipe(Effect.match({
        onSuccess: (item) => HelpPageMessage.SucceededFetchItem({ id, item }),
        onFailure: ({ message }) => HelpPageMessage.FailedFetchItem({ id, reason: message })
      }))
  }))
}

const testId = "data-testid"

export const HelpPage = Html.component({
  name: "HelpPage",
  props: HelpPageProps,
  model: HelpPageModel,
  message: HelpPageMessage
}).make({
  init: ($) => {
    const { initialHits, initialQuery, initialSelected } = $.props
    const long = initialQuery.length >= minQueryLength
    const step = $.set({
      query: initialQuery,
      results: long && initialHits !== null ? { q: initialQuery, hits: initialHits } : null,
      searching: long && initialHits === null,
      searchError: null,
      selected: initialSelected,
      item: initialSelected === null ? ItemState.Idle() : ItemState.Loading()
    })
    const searched = long && initialHits === null ? step.run(SearchHelp.make({ q: initialQuery })) : step
    return initialSelected === null ? searched : searched.run(FetchHelpItem.make({ id: initialSelected }))
  },
  update: {
    UpdatedQuery: ($, { query }) => {
      if (query === $.model.query) return $.model
      if (query.length < minQueryLength) {
        return $.evolve({ query, results: null, searching: false, searchError: null })
          .run(Command.interrupt(SearchHelp))
      }
      return $.evolve({ query, searching: true, searchError: null }).run(SearchHelp.make({ q: query }))
    },
    SucceededSearch: ($, { hits, q }) =>
      q === $.model.query
        ? $.evolve({ results: { q, hits }, searching: false, searchError: null })
        : $.model,
    FailedSearch: ($, { q, reason }) =>
      q === $.model.query
        ? $.evolve({ results: null, searching: false, searchError: reason })
        : $.model,
    ClickedHit: ($, { id }) =>
      $.evolve({ selected: id, item: ItemState.Loading() }).run(FetchHelpItem.make({ id })),
    SucceededFetchItem: ($, { id, item }) =>
      id === $.model.selected
        ? $.evolve({ item: item === null ? ItemState.Missing() : ItemState.Loaded({ item }) })
        : $.model,
    FailedFetchItem: ($, { id, reason }) =>
      id === $.model.selected ? $.evolve({ item: ItemState.Failed({ reason }) }) : $.model,
    ClickedRetryItem: ($) =>
      $.model.selected === null
        ? $.model
        : $.evolve({ item: ItemState.Loading() }).run(FetchHelpItem.make({ id: $.model.selected }))
  },
  view: (h, model) => {
    const { query, selected } = model
    const resultsArea = query.length === 0
      ? []
      : query.length < minQueryLength
      ? [h.p.children(`too short: ${query}`)]
      : model.searchError !== null
      ? [h.p.attr("role", "alert").children(`search failed: ${model.searchError}`)]
      : [
        model.searching && h.p.attr("role", "status").children("searching…"),
        model.results !== null && h.p.children(`${model.results.hits.length} results for ${model.results.q}`),
        model.results !== null && h.ul.children(
          model.results.hits.map((hit) =>
            h.li.key(String(hit.id)).children(
              h.button.attr(testId, "hit").attr("type", "button")
                .attr("aria-current", hit.id === selected ? "true" : "false")
                .on("click", HelpPageMessage.ClickedHit({ id: hit.id }))
                .children(hit.id === selected ? `> ${hit.name}` : hit.name)
            )
          )
        )
      ]
    const pane = selected === null
      ? [h.p.children("pick a result")]
      : ItemState.match(model.item, {
        Idle: () => [h.p.children("pick a result")],
        Loading: () => [h.p.attr("role", "status").children("loading…")],
        Missing: () => [h.p.children(`item ${selected} not found`)],
        Failed: ({ reason }) => [
          h.p.attr("role", "alert").children(`failed: ${reason}`),
          h.button.attr(testId, "retry-item").attr("type", "button")
            .on("click", HelpPageMessage.ClickedRetryItem()).children("Retry")
        ],
        Loaded: ({ item }) => [h.h3(item.name), h.p(item.blurb)]
      })
    return h.section.attr(testId, "help-page").children(
      h.label.attr("for", "help-query").children("Search help"),
      h.input.attrs({ id: "help-query", type: "search", autocomplete: "off" }).attr(testId, "query")
        .value(query)
        .on("input", ({ value }) => HelpPageMessage.UpdatedQuery({ query: value })),
      h.div.attr(testId, "results").attr("aria-live", "polite").children(resultsArea),
      h.div.attr(testId, "item").attr("aria-live", "polite").children(pane)
    )
  }
}).pipe(Component.provide(Layer.mergeAll(SearchHelp.layer, FetchHelpItem.layer).pipe(Layer.provide(Api.layer))))
