import { Effect, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { fetchItem, search } from "./api.js"
import { attempt } from "./backend.ts"

const Hit = Schema.Struct({ id: Schema.Number, name: Schema.String })
const Item = Schema.Struct({ id: Schema.Number, name: Schema.String, blurb: Schema.String })

const HelpMessage = UiSchema.TaggedEnum({
  UpdatedQuery: { query: Schema.String },
  SucceededSearch: { q: Schema.String, hits: Schema.Array(Hit) },
  FailedSearch: { q: Schema.String, reason: Schema.String },
  ClickedHit: { id: Schema.Number },
  SucceededFetchItem: { id: Schema.Number, item: Schema.NullOr(Item) },
  FailedFetchItem: { id: Schema.Number, reason: Schema.String },
  ClickedRetryItem: {}
})

const HelpModel = Schema.Struct({
  query: Schema.String,
  results: Schema.Literals(["idle", "searching", "ready", "failed"]),
  hits: Schema.Array(Hit),
  resultsFor: Schema.String,
  searchError: Schema.NullOr(Schema.String),
  selected: Schema.NullOr(Schema.Number),
  item: Schema.Literals(["none", "loading", "ready", "notFound", "failed"]),
  itemData: Schema.NullOr(Item),
  itemError: Schema.NullOr(Schema.String)
})

class SearchHelp extends Command.Service<SearchHelp>()("help/SearchHelp", {
  args: { q: Schema.String },
  success: HelpMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(({ q }) =>
    attempt(() => search(q)).pipe(Effect.match({
      onSuccess: (hits) => HelpMessage.SucceededSearch({ q, hits }),
      onFailure: (reason) => HelpMessage.FailedSearch({ q, reason })
    }))
  )
}

class FetchItem extends Command.Service<FetchItem>()("help/FetchItem", {
  args: { id: Schema.Number },
  success: HelpMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(({ id }) =>
    attempt(() => fetchItem(id)).pipe(Effect.match({
      onSuccess: (item) => HelpMessage.SucceededFetchItem({ id, item }),
      onFailure: (reason) => HelpMessage.FailedFetchItem({ id, reason })
    }))
  )
}

export const HelpPage = Html.component({
  name: "HelpPage",
  props: Schema.Struct({ query: Schema.String, pick: Schema.NullOr(Schema.Number) }),
  model: HelpModel,
  message: HelpMessage
}).make({
  // Opened from a related hit, the page starts with that query and pick;
  // opened from its tab, both are empty.
  init: ($) => {
    const { query, pick } = $.props
    const searching = query.length >= 2
    const model = {
      query,
      results: searching ? "searching" : "idle",
      hits: [],
      resultsFor: "",
      searchError: null,
      selected: pick,
      item: pick === null ? "none" : "loading",
      itemData: null,
      itemError: null
    } as const
    const commands = [
      ...(searching ? [SearchHelp.make({ q: query })] : []),
      ...(pick === null ? [] : [FetchItem.make({ id: pick })])
    ]
    return $.set({ ...model, hits: [] }).run(...commands)
  },
  update: {
    UpdatedQuery: ($, { query }) => {
      if (query.length === 0) {
        return $.evolve({ query, results: "idle", hits: [], resultsFor: "", searchError: null })
      }
      if (query.length === 1) return $.evolve({ query })
      return $.evolve({ query, results: "searching", searchError: null })
        .run(SearchHelp.make({ q: query }))
    },

    SucceededSearch: ($, { q, hits }) =>
      q !== $.model.query
        ? $.model
        : $.evolve({ results: "ready", hits, resultsFor: q, searchError: null }),

    FailedSearch: ($, { q, reason }) =>
      q !== $.model.query
        ? $.model
        : $.evolve({ results: "failed", hits: [], searchError: `search failed: ${reason}` }),

    ClickedHit: ($, { id }) =>
      $.evolve({ selected: id, item: "loading", itemData: null, itemError: null })
        .run(FetchItem.make({ id })),

    SucceededFetchItem: ($, { id, item }) => {
      if ($.model.selected !== id) return $.model
      if (item === null) return $.evolve({ item: "notFound", itemData: null, itemError: null })
      return $.evolve({ item: "ready", itemData: item, itemError: null })
    },

    FailedFetchItem: ($, { id, reason }) =>
      $.model.selected !== id
        ? $.model
        : $.evolve({ item: "failed", itemData: null, itemError: `failed: ${reason}` }),

    ClickedRetryItem: ($) => {
      const id = $.model.selected
      if (id === null) return $.model
      return $.evolve({ item: "loading", itemError: null }).run(FetchItem.make({ id }))
    }
  },
  view: (h, model) => {
    const q = model.query
    const hitList = model.hits.length === 0
      ? null
      : h.ul.children(model.hits.map((hit) =>
        h.li.key(`${hit.id}`).children(
          h.button.attr("data-testid", "hit")
            .attr("aria-pressed", model.selected === hit.id ? "true" : "false")
            .on("click", HelpMessage.ClickedHit({ id: hit.id }))
            .children(model.selected === hit.id ? `> ${hit.name}` : hit.name)
        )
      ))

    const results = q.length === 0
      ? null
      : q.length === 1
        ? h.p.children(`too short: ${q}`)
        : model.results === "searching"
          ? h.div.children(h.p.children("searching…"), hitList)
          : model.results === "failed"
            ? h.p.children(model.searchError)
            : model.results === "ready"
              ? h.div.children(h.p.children(`${model.hits.length} results for ${model.resultsFor}`), hitList)
              : null

    const itemView = model.selected === null
      ? h.p.children("pick a result")
      : model.item === "loading"
        ? h.p.children("loading…")
        : model.item === "ready" && model.itemData !== null
          ? h.div.children(h.h2.children(model.itemData.name), h.p.children(model.itemData.blurb))
          : model.item === "notFound"
            ? h.p.children(`item ${model.selected} not found`)
            : model.item === "failed"
              ? h.div.children(
                h.p.children(model.itemError),
                h.button.attr("data-testid", "retry-item")
                  .on("click", HelpMessage.ClickedRetryItem())
                  .children("retry")
              )
              : null

    return h.div.children(
      h.label.children(
        "Search help",
        h.input.attr("data-testid", "query")
          .value(model.query)
          .on("input", ({ value }) => HelpMessage.UpdatedQuery({ query: value }))
      ),
      h.div.attr("data-testid", "results").children(results),
      h.section.attr("data-testid", "item").children(itemView)
    )
  }
}).pipe(
  Component.provide(SearchHelp.layer),
  Component.provide(FetchItem.layer)
)
