import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Api, Hit, Item } from "../Api.ts"

/** Shortest query that is sent to the server. */
const minQuery = 2

const HelpMessage = UiSchema.TaggedEnum({
  UpdatedQuery: { q: Schema.String },
  SucceededSearch: { q: Schema.String, hits: Schema.Array(Hit) },
  FailedSearch: { q: Schema.String, reason: Schema.String },
  ClickedHit: { id: Schema.Number },
  SucceededFetchItem: { req: Schema.Number, item: Schema.NullOr(Item) },
  FailedFetchItem: { req: Schema.Number, reason: Schema.String },
  ClickedRetryItem: {}
})

class SearchHelp extends Command.Service<SearchHelp>()("help/SearchHelp", {
  args: { q: Schema.String },
  success: HelpMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ q }) =>
      api.search(q).pipe(Effect.match({
        onSuccess: (hits) => HelpMessage.SucceededSearch({ q, hits }),
        onFailure: ({ reason }) => HelpMessage.FailedSearch({ q, reason })
      }))
  }))
}

class FetchItem extends Command.Service<FetchItem>()("help/FetchItem", {
  args: { req: Schema.Number, id: Schema.Number },
  success: HelpMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ req, id }) =>
      api.fetchItem(id).pipe(Effect.match({
        onSuccess: (item) => HelpMessage.SucceededFetchItem({ req, item }),
        onFailure: ({ reason }) => HelpMessage.FailedFetchItem({ req, reason })
      }))
  }))
}

const Results = Schema.Struct({ q: Schema.String, hits: Schema.Array(Hit) })

const ItemState = Schema.Union([
  Schema.TaggedStruct("Loading", {}),
  Schema.TaggedStruct("Failed", { reason: Schema.String }),
  Schema.TaggedStruct("NotFound", {}),
  Schema.TaggedStruct("Loaded", { item: Item })
])

/** Where the page starts: a query and a selected hit, as if the user had typed and clicked them. */
export const HelpSeed = Schema.Struct({ q: Schema.String, hitId: Schema.Number })
export type HelpSeed = typeof HelpSeed.Type

const HelpPageNoDeps = Html.component({
  name: "HelpPage",
  props: Schema.Struct({ seed: Schema.NullOr(HelpSeed) }),
  model: Schema.Struct({
    q: Schema.String,
    // The last results on screen; they stay while newer ones load.
    results: Schema.NullOr(Results),
    searching: Schema.Boolean,
    searchError: Schema.NullOr(Schema.String),
    selected: Schema.NullOr(Schema.Number),
    itemReq: Schema.Number,
    item: ItemState
  }),
  message: HelpMessage
}).make({
  init: ($) => {
    const seed = $.props.seed
    const empty = $.set({
      q: "",
      results: null,
      searching: false,
      searchError: null,
      selected: null,
      itemReq: 0,
      item: { _tag: "Loading" }
    })
    if (seed === null) return empty
    const searches = seed.q.length >= minQuery
    const withQuery = empty.evolve({ q: seed.q, searching: searches, selected: seed.hitId })
    return searches
      ? withQuery.run(SearchHelp.make({ q: seed.q }), FetchItem.make({ req: 0, id: seed.hitId }))
      : withQuery.run(FetchItem.make({ req: 0, id: seed.hitId }))
  },
  update: {
    UpdatedQuery: ($, { q }) =>
      q.length < minQuery
        ? $.evolve({ q, results: null, searching: false, searchError: null }).run(Command.interrupt(SearchHelp))
        : $.evolve({ q, searching: true, searchError: null }).run(SearchHelp.make({ q })),
    SucceededSearch: ($, { q, hits }) =>
      q !== $.model.q ? $.model : $.evolve({ results: { q, hits }, searching: false, searchError: null }),
    FailedSearch: ($, { q, reason }) =>
      q !== $.model.q ? $.model : $.evolve({ results: null, searching: false, searchError: reason }),
    ClickedHit: ($, { id }) => {
      const req = $.model.itemReq + 1
      return $.evolve({ selected: id, itemReq: req, item: { _tag: "Loading" } }).run(FetchItem.make({ req, id }))
    },
    ClickedRetryItem: ($) => {
      const id = $.model.selected
      if (id === null) return $.model
      const req = $.model.itemReq + 1
      return $.evolve({ itemReq: req, item: { _tag: "Loading" } }).run(FetchItem.make({ req, id }))
    },
    SucceededFetchItem: ($, { req, item }) =>
      req !== $.model.itemReq
        ? $.model
        : $.evolve({ item: item === null ? { _tag: "NotFound" } : { _tag: "Loaded", item } }),
    FailedFetchItem: ($, { req, reason }) =>
      req !== $.model.itemReq ? $.model : $.evolve({ item: { _tag: "Failed", reason } })
  },
  view: (h, model) => {
    const results = () => {
      if (model.q === "") return null
      if (model.q.length < minQuery) return h.p(`too short: ${model.q}`)
      if (model.searchError !== null) return h.p.attr("role", "alert").children(`search failed: ${model.searchError}`)
      return h.div.attr("aria-busy", model.searching ? "true" : "false").children(
        model.searching && h.p.attr("role", "status").children("searching…"),
        model.results !== null && h.p(`${model.results.hits.length} results for ${model.results.q}`),
        model.results !== null && h.ul.children(
          model.results.hits.map((hit) =>
            h.li.key(String(hit.id)).children(
              h.button.attr("data-testid", "hit").attr("type", "button")
                .attr("aria-pressed", hit.id === model.selected ? "true" : "false")
                .on("click", HelpMessage.ClickedHit({ id: hit.id }))
                .children(hit.id === model.selected ? `> ${hit.name}` : hit.name)
            )
          )
        )
      )
    }
    const pane = () => {
      if (model.selected === null) return h.p("pick a result")
      const item = model.item
      switch (item._tag) {
        case "Loading":
          return h.p.attr("role", "status").children("loading…")
        case "NotFound":
          return h.p(`item ${model.selected} not found`)
        case "Failed":
          return h.div.children(
            h.p.attr("role", "alert").children(`failed: ${item.reason}`),
            h.button.attr("data-testid", "retry-item").attr("type", "button")
              .on("click", HelpMessage.ClickedRetryItem()).children("retry")
          )
        case "Loaded":
          return h.article.children(h.h3(item.item.name), h.p(item.item.blurb))
      }
    }
    return h.section.class("page help").children(
      h.h2("Help"),
      h.label.children(
        "Search help ",
        h.input.attr("data-testid", "query").attr("type", "search").value(model.q)
          .on("input", ({ value }) => HelpMessage.UpdatedQuery({ q: value }))
      ),
      h.div.attr("data-testid", "results").attr("aria-live", "polite").children(results()),
      h.div.attr("data-testid", "item").children(pane())
    )
  }
})

export const HelpPage = HelpPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(SearchHelp.layer, FetchItem.layer).pipe(Layer.provide(Api.layer)))
)
