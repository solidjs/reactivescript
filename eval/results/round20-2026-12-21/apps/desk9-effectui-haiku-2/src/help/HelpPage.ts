import { Backend } from "../backend.js"
import * as api from "../api.js"
import { Effect, Layer, Schema, Stream } from "effect"
import { Command, Component, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

const Hit = Schema.Struct({ id: Schema.Number, name: Schema.String })
const Seed = Schema.Struct({ query: Schema.String, hit: Hit })

const HelpModel = Schema.Struct({
  query: Schema.String,
  searchQ: Schema.String,
  hits: Schema.Array(Hit),
  searchStatus: Schema.Literals(["idle", "searching", "loaded", "failed"]),
  searchError: Schema.NullOr(Schema.String),
  selected: Schema.NullOr(Hit),
  item: Schema.Literals(["idle", "loading", "loaded", "missing", "failed"]),
  itemName: Schema.String,
  itemBlurb: Schema.String,
  itemError: Schema.NullOr(Schema.String)
})

const HelpMessage = UiSchema.TaggedEnum({
  Started: {},
  UpdatedQuery: { query: Schema.String },
  LoadedSearch: { q: Schema.String, hits: Schema.Array(Hit) },
  FailedSearch: { q: Schema.String, reason: Schema.String },
  ClickedHit: { id: Schema.Number, name: Schema.String },
  ClickedRetryItem: {},
  LoadedItem: { id: Schema.Number, name: Schema.String, blurb: Schema.String },
  MissedItem: { id: Schema.Number },
  FailedLoadItem: { id: Schema.Number, reason: Schema.String }
})

// Latest-wins: a search or item request overtaken by a newer one delivers nothing.
class SearchHelp extends Command.Service<SearchHelp>()("help/SearchHelp", {
  args: { q: Schema.String },
  success: HelpMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const backend = yield* Backend
    return ({ q }) =>
      backend.call(() => api.search(q)).pipe(Effect.match({
        onSuccess: (hits) => HelpMessage.LoadedSearch({ q, hits }),
        onFailure: (reason) => HelpMessage.FailedSearch({ q, reason })
      }))
  }))
}

class LoadHelpItem extends Command.Service<LoadHelpItem>()("help/LoadHelpItem", {
  args: { id: Schema.Number },
  success: HelpMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const backend = yield* Backend
    return ({ id }) =>
      backend.call(() => api.fetchItem(id)).pipe(Effect.match({
        onSuccess: (item) => item === null
          ? HelpMessage.MissedItem({ id })
          : HelpMessage.LoadedItem({ id, name: item.name, blurb: item.blurb }),
        onFailure: (reason) => HelpMessage.FailedLoadItem({ id, reason })
      }))
  }))
}

const emptyHelp = {
  query: "",
  searchQ: "",
  hits: [],
  searchStatus: "idle",
  searchError: null,
  selected: null,
  item: "idle",
  itemName: "",
  itemBlurb: "",
  itemError: null
} as const

export const HelpPage = Html.component({
  name: "HelpPage",
  props: Schema.Struct({ seed: Schema.NullOr(Seed) }),
  model: HelpModel,
  message: HelpMessage
}).make({
  // A seed comes from a related hit on the issues page: the page opens as if
  // the user had typed the query and picked the hit.
  init: ($) => {
    const seed = $.props.seed
    return seed === null
      ? { ...emptyHelp }
      : { ...emptyHelp, query: seed.query, searchStatus: "searching", selected: seed.hit, item: "loading" }
  },
  subscriptions: () => [Subscription.make("started", Stream.make(HelpMessage.Started()))],
  update: {
    Started: ($) => {
      const seed = $.props.seed
      return seed === null
        ? $.model
        : $.run(SearchHelp.make({ q: seed.query })).run(LoadHelpItem.make({ id: seed.hit.id }))
    },
    UpdatedQuery: ($, { query }) => {
      if (query.length < 2) return $.evolve({ query, searchStatus: "idle", searchError: null, hits: [] })
      return $.evolve({ query, searchStatus: "searching", searchError: null }).run(SearchHelp.make({ q: query }))
    },
    LoadedSearch: ($, { q, hits }) =>
      q !== $.model.query ? $.model : $.evolve({ searchStatus: "loaded", searchQ: q, hits, searchError: null }),
    FailedSearch: ($, { q, reason }) =>
      q !== $.model.query ? $.model : $.evolve({ searchStatus: "failed", searchQ: q, hits: [], searchError: reason }),
    ClickedHit: ($, { id, name }) =>
      $.evolve({ selected: { id, name }, item: "loading", itemError: null }).run(LoadHelpItem.make({ id })),
    ClickedRetryItem: ($) => {
      const selected = $.model.selected
      return selected === null
        ? $.model
        : $.evolve({ item: "loading", itemError: null }).run(LoadHelpItem.make({ id: selected.id }))
    },
    LoadedItem: ($, { id, name, blurb }) =>
      $.model.selected?.id !== id
        ? $.model
        : $.evolve({ item: "loaded", itemName: name, itemBlurb: blurb, itemError: null }),
    MissedItem: ($, { id }) =>
      $.model.selected?.id !== id ? $.model : $.evolve({ item: "missing", itemError: null }),
    FailedLoadItem: ($, { id, reason }) =>
      $.model.selected?.id !== id ? $.model : $.evolve({ item: "failed", itemError: reason })
  },
  view: (h, m) => {
    const short = m.query.length === 1
    const results = h.div.attr("data-testid", "results").attr("aria-live", "polite").children(
      short && h.p.children(`too short: ${m.query}`),
      m.query.length >= 2 && m.searchStatus === "searching" && h.p.children("searching…"),
      m.query.length >= 2 && m.searchStatus === "failed" && h.p.attr("role", "alert").children(`search failed: ${m.searchError}`),
      m.query.length >= 2 && m.searchStatus === "loaded" && h.p.children(`${m.hits.length} results for ${m.searchQ}`),
      m.query.length >= 2 && m.hits.length > 0 && h.ul.children(m.hits.map((hit) => {
        const picked = m.selected !== null && m.selected.id === hit.id
        return h.li.key(String(hit.id)).attr("data-testid", "hit")
          .on("click", HelpMessage.ClickedHit({ id: hit.id, name: hit.name }))
          .children(h.button.attr("type", "button").children(`${picked ? "> " : ""}${hit.name}`))
      }))
    )

    const selected = m.selected
    const item = selected === null
      ? h.p.children("pick a result")
      : m.item === "loading"
        ? h.p.children("loading…")
        : m.item === "loaded"
          ? h.div.children(h.h2.children(m.itemName), h.p.children(m.itemBlurb))
          : m.item === "missing"
            ? h.p.attr("role", "alert").children(`item ${selected.id} not found`)
            : h.div.children(
              h.p.attr("role", "alert").children(`failed: ${m.itemError}`),
              h.button.attr("type", "button").attr("data-testid", "retry-item")
                .on("click", HelpMessage.ClickedRetryItem()).children("retry")
            )

    return h.section.children(
      h.label.children(
        "Search ",
        h.input.attr("type", "search").attr("data-testid", "query").value(m.query)
          .on("input", ({ value }) => HelpMessage.UpdatedQuery({ query: value }))
      ),
      results,
      h.section.attr("data-testid", "item").attr("aria-label", "Help item").children(item)
    )
  }
}).pipe(Component.provide(Layer.mergeAll(SearchHelp.layer, LoadHelpItem.layer)))
