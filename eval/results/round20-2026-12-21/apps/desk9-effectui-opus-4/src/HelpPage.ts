import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Api, Hit, Item, testId } from "./domain.ts"

export const HelpPageMessage = UiSchema.TaggedEnum({
  UpdatedQuery: { query: Schema.String },
  ClickedHit: { id: Schema.Number },
  ClickedRetryItem: {},
  SucceededSearchHelp: { q: Schema.String, hits: Schema.Array(Hit) },
  FailedSearchHelp: { q: Schema.String, message: Schema.String },
  SucceededFetchItem: { id: Schema.Number, item: Schema.NullOr(Item) },
  FailedFetchItem: { id: Schema.Number, message: Schema.String }
})

// A newer search replaces an older one still in the air.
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
        onFailure: (message) => HelpPageMessage.FailedSearchHelp({ q, message })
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
        onFailure: (message) => HelpPageMessage.FailedFetchItem({ id, message })
      }))
  }))
}

const SearchState = UiSchema.TaggedEnum({
  Idle: {},
  Searching: {},
  Failed: { message: Schema.String }
})

const ItemState = UiSchema.TaggedEnum({
  Idle: {},
  Loading: {},
  Loaded: { item: Item },
  Missing: {},
  Failed: { message: Schema.String }
})

const minQueryLength = 2

const HelpPageDef = Html.component({
  name: "HelpPage",
  // Seeds, read only in `init`: the related-help link opens the page on a query and a hit.
  props: Schema.Struct({ initialQuery: Schema.String, initialHitId: Schema.NullOr(Schema.Number) }),
  model: Schema.Struct({
    query: Schema.String,
    search: SearchState,
    // The results on screen, kept while a newer search runs.
    shown: Schema.NullOr(Schema.Struct({ q: Schema.String, hits: Schema.Array(Hit) })),
    selected: Schema.NullOr(Schema.Number),
    item: ItemState
  }),
  message: HelpPageMessage,
  restore: false
})

export const HelpPageNoDeps = HelpPageDef.make({
  init: ($) => {
    const { initialHitId, initialQuery } = $.props
    const searching = initialQuery.length >= minQueryLength
    const step = $.set({
      query: initialQuery,
      search: searching ? SearchState.Searching() : SearchState.Idle(),
      shown: null,
      selected: initialHitId,
      item: initialHitId === null ? ItemState.Idle() : ItemState.Loading()
    })
    const withSearch = searching ? step.run(SearchHelp.make({ q: initialQuery })) : step
    return initialHitId === null ? withSearch : withSearch.run(FetchItem.make({ id: initialHitId }))
  },
  update: {
    UpdatedQuery: ($, { query }) =>
      query.length < minQueryLength
        ? $.evolve({ query, search: SearchState.Idle(), shown: null }).run(Command.interrupt(SearchHelp))
        : $.evolve({ query, search: SearchState.Searching() }).run(SearchHelp.make({ q: query })),
    SucceededSearchHelp: ($, { hits, q }) =>
      q === $.model.query ? $.evolve({ search: SearchState.Idle(), shown: { q, hits } }) : $.model,
    FailedSearchHelp: ($, { message, q }) =>
      q === $.model.query ? $.evolve({ search: SearchState.Failed({ message }), shown: null }) : $.model,
    ClickedHit: ($, { id }) =>
      id === $.model.selected && ($.model.item._tag === "Loading" || $.model.item._tag === "Loaded")
        ? $.model
        : $.evolve({ selected: id, item: ItemState.Loading() }).run(FetchItem.make({ id })),
    ClickedRetryItem: ($) =>
      $.model.selected === null
        ? $.model
        : $.evolve({ item: ItemState.Loading() }).run(FetchItem.make({ id: $.model.selected })),
    SucceededFetchItem: ($, { id, item }) =>
      id === $.model.selected
        ? $.evolve({ item: item === null ? ItemState.Missing() : ItemState.Loaded({ item }) })
        : $.model,
    FailedFetchItem: ($, { id, message }) =>
      id === $.model.selected ? $.evolve({ item: ItemState.Failed({ message }) }) : $.model
  },
  view: (h, model) => {
    const q = model.query
    const results = q === ""
      ? null
      : q.length < minQueryLength
      ? h.p(`too short: ${q}`)
      : [
        model.search._tag === "Searching" && h.p.attr("role", "status").children("searching…"),
        model.search._tag === "Failed" && h.p.attr("role", "alert").children(`search failed: ${model.search.message}`),
        model.shown !== null && h.div(
          h.p(`${model.shown.hits.length} results for ${model.shown.q}`),
          h.ul(model.shown.hits.map((hit) =>
            h.li.key(String(hit.id))
              .attrs({ [testId]: "hit", role: "button", tabindex: "0", "aria-current": hit.id === model.selected ? "true" : undefined })
              .on("click", HelpPageMessage.ClickedHit({ id: hit.id }))
              .on("keydown", ({ key }) => key === "Enter" || key === " " ? HelpPageMessage.ClickedHit({ id: hit.id }) : undefined, { preventDefault: true })
              .children(hit.id === model.selected ? `> ${hit.name}` : hit.name)
          ))
        )
      ]
    const item = ItemState.match(model.item, {
      Idle: () => h.p("pick a result"),
      Loading: () => h.p.attr("role", "status").children("loading…"),
      Loaded: ({ item }) => [h.h3(item.name), h.p(item.blurb)],
      Missing: () => h.p(`item ${model.selected} not found`),
      Failed: ({ message }) => [
        h.p.attr("role", "alert").children(`failed: ${message}`),
        h.button.attrs({ type: "button", [testId]: "retry-item" })
          .on("click", HelpPageMessage.ClickedRetryItem()).children("retry")
      ]
    })
    return h.section.attr("aria-label", "Help").children(
      h.label(
        "Search help ",
        h.input.attrs({ type: "search", [testId]: "query" }).value(model.query)
          .on("input", ({ value }) => HelpPageMessage.UpdatedQuery({ query: value }))
      ),
      h.div.attrs({ [testId]: "results", "aria-live": "polite" }).children(results),
      h.div.attr(testId, "item").children(item)
    )
  }
})

export const HelpPage = HelpPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(SearchHelp.layer, FetchItem.layer))
)
