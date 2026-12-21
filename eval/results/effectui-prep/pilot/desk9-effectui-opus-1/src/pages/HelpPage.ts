import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HelpItem, Hit, minQueryLength } from "../domain/HelpItem.ts"
import { Help } from "../help/Help.ts"

const HelpPageMessage = UiSchema.TaggedEnum({
  UpdatedQuery: { query: Schema.String },
  SucceededSearch: { q: Schema.String, hits: Schema.Array(Hit) },
  FailedSearch: { q: Schema.String, message: Schema.String },
  ClickedHit: { id: Schema.Number },
  ClickedRetryItem: {},
  SucceededFetchItem: { id: Schema.Number, item: Schema.NullOr(HelpItem) },
  FailedFetchItem: { id: Schema.Number, message: Schema.String }
})

// A newer query replaces the search in flight.
class SearchHelp extends Command.Service<SearchHelp>()("help/SearchHelp", {
  args: { q: Schema.String },
  success: HelpPageMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const help = yield* Help
    return ({ q }) =>
      help.search(q).pipe(Effect.match({
        onSuccess: (hits) => HelpPageMessage.SucceededSearch({ q, hits }),
        onFailure: ({ message }) => HelpPageMessage.FailedSearch({ q, message })
      }))
  }))
}

// Picking another hit replaces the fetch in flight.
class FetchHelpItem extends Command.Service<FetchHelpItem>()("help/FetchHelpItem", {
  args: { id: Schema.Number },
  success: HelpPageMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const help = yield* Help
    return ({ id }) =>
      help.item(id).pipe(Effect.match({
        onSuccess: (item) => HelpPageMessage.SucceededFetchItem({ id, item }),
        onFailure: ({ message }) => HelpPageMessage.FailedFetchItem({ id, message })
      }))
  }))
}

const ItemPane = UiSchema.TaggedEnum({
  Loading: {},
  Loaded: { item: HelpItem },
  NotFound: {},
  Failed: { message: Schema.String }
})

const HelpPageModel = Schema.Struct({
  query: Schema.String,
  // The results on screen and the query they answer. They stay while a newer
  // search runs, until its answer replaces them.
  results: Schema.NullOr(Schema.Struct({ q: Schema.String, hits: Schema.Array(Hit) })),
  searching: Schema.Boolean,
  searchError: Schema.NullOr(Schema.String),
  selected: Schema.NullOr(Schema.Number),
  item: ItemPane
})
type HelpPageModel = typeof HelpPageModel.Type

const isSearchable = (q: string) => Array.from(q).length >= minQueryLength

export const HelpPage = Html.component({
  name: "HelpPage",
  // Opening the page from an issue's related help: the query typed and the hit clicked.
  props: Schema.Struct({
    opened: Schema.NullOr(Schema.Struct({ query: Schema.String, hitId: Schema.Number }))
  }),
  model: HelpPageModel,
  message: HelpPageMessage
}).make({
  init: ($) => {
    const opened = $.props.opened
    const base: HelpPageModel = {
      query: "",
      results: null,
      searching: false,
      searchError: null,
      selected: null,
      item: ItemPane.Loading()
    }
    if (opened === null) return $.set(base)
    const searchable = isSearchable(opened.query)
    const step = $.set({
      ...base,
      query: opened.query,
      searching: searchable,
      selected: opened.hitId
    }).run(FetchHelpItem.make({ id: opened.hitId }))
    return searchable ? step.run(SearchHelp.make({ q: opened.query })) : step
  },
  update: {
    UpdatedQuery: ($, { query }) =>
      isSearchable(query)
        ? $.evolve({ query, searching: true, searchError: null }).run(SearchHelp.make({ q: query }))
        : $.evolve({ query, results: null, searching: false, searchError: null }).run(
          Command.interrupt(SearchHelp)
        ),
    SucceededSearch: ($, { hits, q }) =>
      q === $.model.query ? $.evolve({ results: { q, hits }, searching: false, searchError: null }) : $.model,
    FailedSearch: ($, { message, q }) =>
      q === $.model.query
        ? $.evolve({ results: null, searching: false, searchError: `search failed: ${message}` })
        : $.model,
    ClickedHit: ($, { id }) =>
      $.evolve({ selected: id, item: ItemPane.Loading() }).run(FetchHelpItem.make({ id })),
    ClickedRetryItem: ($) =>
      $.model.selected === null
        ? $.model
        : $.evolve({ item: ItemPane.Loading() }).run(FetchHelpItem.make({ id: $.model.selected })),
    SucceededFetchItem: ($, { id, item }) =>
      id === $.model.selected
        ? $.evolve({ item: item === null ? ItemPane.NotFound() : ItemPane.Loaded({ item }) })
        : $.model,
    FailedFetchItem: ($, { id, message }) =>
      id === $.model.selected ? $.evolve({ item: ItemPane.Failed({ message }) }) : $.model
  },
  view: (h, model) =>
    h.section.attr("aria-label", "Help").children(
      h.h2("Help"),
      h.input
        .attrs({ type: "search", "data-testid": "query", "aria-label": "Search help" })
        .value(model.query)
        .on("input", ({ value }) => HelpPageMessage.UpdatedQuery({ query: value })),
      h.div.attrs({ "data-testid": "results", "aria-live": "polite" }).children(
        model.query === ""
          ? null
          : !isSearchable(model.query)
          ? h.p(`too short: ${model.query}`)
          : [
            model.searching && h.p.attr("role", "status").children("searching…"),
            model.searchError !== null && h.p.attr("role", "alert").children(model.searchError),
            model.results !== null && h.p(`${model.results.hits.length} results for ${model.results.q}`),
            model.results !== null && h.ul(
              model.results.hits.map((hit) =>
                h.li.key(String(hit.id)).children(
                  h.button
                    .attrs({
                      type: "button",
                      "data-testid": "hit",
                      "aria-current": hit.id === model.selected ? "true" : undefined
                    })
                    .on("click", HelpPageMessage.ClickedHit({ id: hit.id }))
                    .children(hit.id === model.selected ? `> ${hit.name}` : hit.name)
                )
              )
            )
          ]
      ),
      h.div.attrs({ "data-testid": "item", "aria-live": "polite" }).children(
        model.selected === null
          ? h.p("pick a result")
          : ItemPane.match(model.item, {
            Loading: () => h.p.attr("role", "status").children("loading…"),
            Loaded: ({ item }) => [h.h3(item.name), h.p(item.blurb)],
            NotFound: () => h.p(`item ${model.selected} not found`),
            Failed: ({ message }) => [
              h.p.attr("role", "alert").children(`failed: ${message}`),
              h.button.attrs({ type: "button", "data-testid": "retry-item" })
                .on("click", HelpPageMessage.ClickedRetryItem())
                .children("Retry")
            ]
          })
      )
    )
}).pipe(
  Component.provide(Layer.mergeAll(SearchHelp.layer, FetchHelpItem.layer))
)
