import { Effect, Layer, Schema, Stream } from "effect"
import { Component, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Backend, call } from "../backend/Backend.ts"

const Hit = Schema.Struct({ id: Schema.Number, name: Schema.String })
const Item = Schema.Struct({ id: Schema.Number, name: Schema.String, blurb: Schema.String })
const ItemLoad = Schema.Literals(["idle", "loading", "loaded", "notFound", "failed"])

/** Where the page starts: a query, and optionally a hit already selected. */
export const HelpProps = Schema.Struct({ query: Schema.String, hit: Schema.NullOr(Hit) })

const HelpModel = Schema.Struct({
  query: Schema.String,
  // The query being searched for now, while its answer is pending.
  pending: Schema.NullOr(Schema.String),
  // The last answer shown. It stays on screen until a new one replaces it.
  shown: Schema.NullOr(Schema.Struct({ q: Schema.String, hits: Schema.Array(Hit) })),
  failure: Schema.NullOr(Schema.Struct({ q: Schema.String, reason: Schema.String })),
  selected: Schema.NullOr(Hit),
  item: ItemLoad,
  found: Schema.NullOr(Item),
  itemError: Schema.String,
  itemAttempt: Schema.Number
})

const HelpMessage = UiSchema.TaggedEnum({
  UpdatedQuery: { query: Schema.String },
  LoadedSearch: { q: Schema.String, hits: Schema.Array(Hit) },
  FailedSearch: { q: Schema.String, reason: Schema.String },
  ClickedHit: { id: Schema.Number, name: Schema.String },
  ClickedRetryItem: {},
  LoadedItem: { id: Schema.Number, item: Schema.NullOr(Item) },
  FailedItem: { id: Schema.Number, reason: Schema.String }
})

const loadSearch = (q: string) =>
  Stream.fromEffect(call((api) => api.search(q)).pipe(Effect.match({
    onSuccess: (hits) => HelpMessage.LoadedSearch({ q, hits }),
    onFailure: (reason) => HelpMessage.FailedSearch({ q, reason })
  })))

const loadItem = (id: number) =>
  Stream.fromEffect(call((api) => api.fetchItem(id)).pipe(Effect.match({
    onSuccess: (item) => HelpMessage.LoadedItem({ id, item }),
    onFailure: (reason) => HelpMessage.FailedItem({ id, reason })
  })))

export const HelpPage = Html.component({
  name: "HelpPage",
  props: HelpProps,
  model: HelpModel,
  message: HelpMessage
}).make({
  init: ($) => ({
    query: $.props.query,
    pending: $.props.query.length >= 2 ? $.props.query : null,
    shown: null,
    failure: null,
    selected: $.props.hit,
    item: $.props.hit === null ? "idle" : "loading",
    found: null,
    itemError: "",
    itemAttempt: 0
  }),
  // A search runs while the query has two characters or more; typing again
  // changes the key and ends the search for the old text.
  subscriptions: ({ model }) => {
    const query = model.query
    const selected = model.selected
    return [
      query.length >= 2 && Subscription.make("search", query, loadSearch),
      selected !== null &&
      Subscription.make("item", `${selected.id}:${model.itemAttempt}`, () => loadItem(selected.id))
    ]
  },
  update: {
    UpdatedQuery: ($, { query }) =>
      $.evolve({ query, pending: query.length >= 2 ? query : null, failure: null }),

    LoadedSearch: ($, { q, hits }) =>
      q !== $.model.query
        ? $.evolve({})
        : $.evolve({ pending: null, shown: { q, hits }, failure: null }),

    FailedSearch: ($, { q, reason }) =>
      q !== $.model.query
        ? $.evolve({})
        : $.evolve({ pending: null, shown: null, failure: { q, reason } }),

    ClickedHit: ($, { id, name }) =>
      $.evolve({
        selected: { id, name },
        item: "loading",
        found: null,
        itemError: "",
        itemAttempt: (n) => n + 1
      }),

    ClickedRetryItem: ($) =>
      $.evolve({ item: "loading", itemError: "", itemAttempt: (n) => n + 1 }),

    LoadedItem: ($, { id, item }) => {
      if ($.model.selected?.id !== id) return $.evolve({})
      return item === null
        ? $.evolve({ item: "notFound", found: null })
        : $.evolve({ item: "loaded", found: item })
    },

    FailedItem: ($, { id, reason }) =>
      $.model.selected?.id !== id
        ? $.evolve({})
        : $.evolve({ item: "failed", itemError: reason })
  },
  view: (h, model) => {
    const selected = model.selected

    const resultsView = model.query === ""
      ? null
      : model.query.length === 1
      ? h.p.children(`too short: ${model.query}`)
      : h.div.children(
        model.pending !== null && h.p.children("searching…"),
        model.failure !== null && model.pending === null &&
          h.p.attr("role", "alert").children(`search failed: ${model.failure.reason}`),
        model.shown !== null && h.p.children(`${model.shown.hits.length} results for ${model.shown.q}`),
        model.shown !== null && h.ul.children(model.shown.hits.map((hit) =>
          h.li.key(String(hit.id))
            .attr("data-testid", "hit")
            .on("click", HelpMessage.ClickedHit({ id: hit.id, name: hit.name }))
            .children(selected?.id === hit.id ? `> ${hit.name}` : hit.name)
        ))
      )

    const itemView = selected === null
      ? h.p.children("pick a result")
      : model.item === "loading"
      ? h.p.children("loading…")
      : model.item === "loaded" && model.found !== null
      ? h.div.children(h.h2.children(model.found.name), h.p.children(model.found.blurb))
      : model.item === "notFound"
      ? h.p.children(`item ${selected.id} not found`)
      : model.item === "failed"
      ? h.div.children(
        h.p.attr("role", "alert").children(`failed: ${model.itemError}`),
        h.button.attr("data-testid", "retry-item").on("click", HelpMessage.ClickedRetryItem()).children("Retry")
      )
      : null

    return h.div.children(
      h.label.children(
        "Search ",
        h.input.attr("data-testid", "query")
          .value(model.query)
          .on("input", ({ value }) => HelpMessage.UpdatedQuery({ query: value }))
      ),
      h.section.attr("data-testid", "results").attr("aria-label", "Results").children(resultsView),
      h.section.attr("data-testid", "item").attr("aria-label", "Item").children(itemView)
    )
  }
}).pipe(Component.provide(Backend.layer))
