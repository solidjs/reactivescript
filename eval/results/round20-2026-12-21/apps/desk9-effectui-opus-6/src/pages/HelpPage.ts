import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as api from "../api.js"
import { call, Hit, Item } from "../domain/Desk.ts"

export const HelpPageMessage = UiSchema.TaggedEnum({
  UpdatedQuery: { query: Schema.String },
  SucceededSearch: { token: Schema.Number, q: Schema.String, hits: Schema.Array(Hit) },
  FailedSearch: { token: Schema.Number, message: Schema.String },
  ClickedHit: { id: Schema.Number },
  ClickedRetryItem: {},
  SucceededFetchItem: { token: Schema.Number, id: Schema.Number, item: Schema.NullOr(Item) },
  FailedFetchItem: { token: Schema.Number, id: Schema.Number, message: Schema.String }
})

class Search extends Command.Service<Search>()("help/Search", {
  args: { token: Schema.Number, q: Schema.String },
  success: HelpPageMessage
}) {
  static readonly layer = this.toLayer(({ q, token }) =>
    call(() => api.search(q)).pipe(Effect.match({
      onSuccess: (hits) => HelpPageMessage.SucceededSearch({ token, q, hits }),
      onFailure: (message) => HelpPageMessage.FailedSearch({ token, message })
    }))
  )
}

class FetchItem extends Command.Service<FetchItem>()("help/FetchItem", {
  args: { token: Schema.Number, id: Schema.Number },
  success: HelpPageMessage
}) {
  static readonly layer = this.toLayer(({ id, token }) =>
    call(() => api.fetchItem(id)).pipe(Effect.match({
      onSuccess: (item) => HelpPageMessage.SucceededFetchItem({ token, id, item }),
      onFailure: (message) => HelpPageMessage.FailedFetchItem({ token, id, message })
    }))
  )
}

const SearchStatus = Schema.Literals(["idle", "searching", "done", "failed"])
const ItemStatus = Schema.Literals(["loading", "loaded", "missing", "failed"])

export const HelpPageModel = Schema.Struct({
  query: Schema.String,
  search: SearchStatus,
  searchToken: Schema.Number,
  searchError: Schema.String,
  /** The results on screen and the query they answer. */
  results: Schema.NullOr(Schema.Struct({ q: Schema.String, hits: Schema.Array(Hit) })),
  selected: Schema.NullOr(Schema.Number),
  item: ItemStatus,
  itemToken: Schema.Number,
  itemValue: Schema.NullOr(Item),
  itemError: Schema.String
})
export type HelpPageModel = typeof HelpPageModel.Type

export const MIN_QUERY = 2

export const HelpPageNoDeps = Html.component({
  name: "HelpPage",
  props: Schema.Struct({
    /** Where the page starts: a query typed in and a hit picked, or empty. */
    initialQuery: Schema.String,
    initialHit: Schema.NullOr(Schema.Number)
  }),
  model: HelpPageModel,
  message: HelpPageMessage
}).make({
  init: ($) => {
    const query = $.props.initialQuery
    const hit = $.props.initialHit
    const searching = query.length >= MIN_QUERY
    const step = $.set({
      query,
      search: searching ? "searching" : "idle",
      searchToken: 0,
      searchError: "",
      results: null,
      selected: hit,
      item: "loading",
      itemToken: 0,
      itemValue: null,
      itemError: ""
    })
    return searching && hit !== null
      ? step.run(Search.make({ token: 0, q: query }), FetchItem.make({ token: 0, id: hit }))
      : searching
      ? step.run(Search.make({ token: 0, q: query }))
      : hit !== null
      ? step.run(FetchItem.make({ token: 0, id: hit }))
      : step
  },
  update: {
    UpdatedQuery: ($, { query }) => {
      if (query === $.model.query) return $.model
      const token = $.model.searchToken + 1
      if (query.length < MIN_QUERY) {
        // Nothing is asked; any search in the air is cut and its answer ignored.
        return $.evolve({ query, search: "idle", searchToken: token, results: null, searchError: "" })
          .run(Command.interrupt(Search))
      }
      return $.evolve({ query, search: "searching", searchToken: token, searchError: "" })
        .run(Search.make({ token, q: query }))
    },
    SucceededSearch: ($, { hits, q, token }) =>
      token !== $.model.searchToken ? $.model : $.evolve({ search: "done", results: { q, hits } }),
    FailedSearch: ($, { message, token }) =>
      token !== $.model.searchToken
        ? $.model
        : $.evolve({ search: "failed", searchError: message, results: null }),
    ClickedHit: ($, { id }) => {
      if (id === $.model.selected && $.model.item !== "failed") return $.model
      const token = $.model.itemToken + 1
      return $.evolve({ selected: id, item: "loading", itemToken: token, itemValue: null, itemError: "" })
        .run(FetchItem.make({ token, id }))
    },
    ClickedRetryItem: ($) => {
      const id = $.model.selected
      if (id === null) return $.model
      const token = $.model.itemToken + 1
      return $.evolve({ item: "loading", itemToken: token, itemValue: null, itemError: "" })
        .run(FetchItem.make({ token, id }))
    },
    SucceededFetchItem: ($, { item, token }) =>
      token !== $.model.itemToken
        ? $.model
        : $.evolve({ item: item === null ? "missing" : "loaded", itemValue: item }),
    FailedFetchItem: ($, { message, token }) =>
      token !== $.model.itemToken ? $.model : $.evolve({ item: "failed", itemError: message })
  },
  view: (h, model) => {
    const q = model.query
    const resultsView = q === ""
      ? null
      : q.length < MIN_QUERY
      ? h.p(`too short: ${q}`)
      : h.div(
        model.search === "searching" && h.p.attr("role", "status").children("searching…"),
        model.search === "failed" && h.p.attr("role", "alert").children(`search failed: ${model.searchError}`),
        model.search !== "failed" && model.results !== null && h.div.attr(
          "aria-busy",
          model.search === "searching" ? "true" : "false"
        ).children(
          h.p(`${model.results.hits.length} results for ${model.results.q}`),
          h.ul(model.results.hits.map((hit) =>
            h.li.key(String(hit.id)).children(
              h.button.attr("type", "button").attr("data-testid", "hit")
                .attr("aria-current", hit.id === model.selected ? "true" : "false")
                .on("click", HelpPageMessage.ClickedHit({ id: hit.id }))
                .children(hit.id === model.selected ? `> ${hit.name}` : hit.name)
            )
          ))
        )
      )
    const id = model.selected
    const itemView = id === null
      ? h.p("pick a result")
      : model.item === "loading"
      ? h.p.attr("role", "status").children("loading…")
      : model.item === "missing"
      ? h.p(`item ${id} not found`)
      : model.item === "failed"
      ? h.div(
        h.p.attr("role", "alert").children(`failed: ${model.itemError}`),
        h.button.attr("type", "button").attr("data-testid", "retry-item")
          .on("click", HelpPageMessage.ClickedRetryItem()).children("Retry")
      )
      : model.itemValue !== null
      ? h.article(h.h3(model.itemValue.name), h.p(model.itemValue.blurb))
      : null
    return h.section.attr("aria-label", "Help").children(
      h.h2("Help"),
      h.label.attr("for", "help-query").children("Search help"),
      " ",
      h.input.id("help-query").attr("type", "search").attr("data-testid", "query")
        .attr("autocomplete", "off")
        .value(model.query)
        .on("input", ({ value }) => HelpPageMessage.UpdatedQuery({ query: value })),
      h.div.attr("data-testid", "results").attr("aria-live", "polite").children(resultsView),
      h.div.attr("data-testid", "item").children(itemView)
    )
  }
})

export const HelpPage = HelpPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(Search.layer, FetchItem.layer))
)
