import { Effect, Layer, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as Api from "./api.js"
import { attempt } from "./attempt"

const Hit = Schema.Struct({ id: Schema.Number, name: Schema.String })
const Item = Schema.Struct({ id: Schema.Number, name: Schema.String, blurb: Schema.String })

/** What the results area shows for the query. */
const Results = UiSchema.TaggedEnum({
  Idle: {},
  Short: { q: Schema.String },
  /** a search in the air; `hits` (for `shownFor`) stay on screen until the answer replaces them */
  Searching: { q: Schema.String, shownFor: Schema.String, hits: Schema.Array(Hit) },
  Found: { q: Schema.String, hits: Schema.Array(Hit) },
  Failed: { q: Schema.String, reason: Schema.String }
})

/** What the help pane shows for the selected hit. */
const ItemState = UiSchema.TaggedEnum({
  Nothing: {},
  Loading: { id: Schema.Number },
  Shown: { item: Item },
  Missing: { id: Schema.Number },
  Failed: { id: Schema.Number, reason: Schema.String }
})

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
  results: Results,
  selected: Schema.NullOr(Schema.Number),
  item: ItemState
})
type HelpModel = typeof HelpModel.Type

/** The hits on screen and the query they answer. */
const shown = (results: HelpModel["results"]): { q: string; hits: ReadonlyArray<typeof Hit.Type> } => {
  if (results._tag === "Found") return { q: results.q, hits: results.hits }
  if (results._tag === "Searching") return { q: results.shownFor, hits: results.hits }
  return { q: "", hits: [] }
}

class SearchHelp extends Command.Service<SearchHelp>()("help/SearchHelp", {
  args: { q: Schema.String },
  success: HelpMessage
}) {
  static readonly layer = this.toLayer(({ q }) =>
    attempt(() => Api.search(q)).pipe(Effect.match({
      onSuccess: (hits) => HelpMessage.SucceededSearch({ q, hits }),
      onFailure: (reason) => HelpMessage.FailedSearch({ q, reason })
    }))
  )
}

class FetchItem extends Command.Service<FetchItem>()("help/FetchItem", {
  args: { id: Schema.Number },
  success: HelpMessage
}) {
  static readonly layer = this.toLayer(({ id }) =>
    attempt(() => Api.fetchItem(id)).pipe(Effect.match({
      onSuccess: (item) => HelpMessage.SucceededFetchItem({ id, item }),
      onFailure: (reason) => HelpMessage.FailedFetchItem({ id, reason })
    }))
  )
}

/** Seed: the query and hit a related-help link opens the page with. */
const HelpProps = Schema.Struct({
  seed: Schema.NullOr(Schema.Struct({ query: Schema.String, id: Schema.Number }))
})

export const HelpPage = Html.component({
  name: "HelpPage",
  props: HelpProps,
  model: HelpModel,
  message: HelpMessage
}).make({
  init: ($) => {
    const seed = $.props.seed
    if (seed === null) {
      return { query: "", results: Results.Idle(), selected: null, item: ItemState.Nothing() }
    }
    const results = seed.query.length === 0
      ? Results.Idle()
      : seed.query.length < 2
      ? Results.Short({ q: seed.query })
      : Results.Searching({ q: seed.query, shownFor: "", hits: [] })
    const step = $.set({
      query: seed.query,
      results,
      selected: seed.id,
      item: ItemState.Loading({ id: seed.id })
    }).run(FetchItem.make({ id: seed.id }))
    return seed.query.length < 2 ? step : step.run(SearchHelp.make({ q: seed.query }))
  },
  update: {
    UpdatedQuery: ($, { query }) => {
      if (query.length === 0) return $.evolve({ query, results: Results.Idle() })
      if (query.length < 2) return $.evolve({ query, results: Results.Short({ q: query }) })
      const previous = shown($.model.results)
      return $.evolve({
        query,
        results: Results.Searching({ q: query, shownFor: previous.q, hits: [...previous.hits] })
      }).run(SearchHelp.make({ q: query }))
    },
    SucceededSearch: ($, { q, hits }) =>
      q !== $.model.query ? $.model : $.evolve({ results: Results.Found({ q, hits }) }),
    FailedSearch: ($, { q, reason }) =>
      q !== $.model.query ? $.model : $.evolve({ results: Results.Failed({ q, reason }) }),
    ClickedHit: ($, { id }) =>
      $.evolve({ selected: id, item: ItemState.Loading({ id }) }).run(FetchItem.make({ id })),
    SucceededFetchItem: ($, { id, item }) => {
      if (id !== $.model.selected) return $.model
      return $.evolve({ item: item === null ? ItemState.Missing({ id }) : ItemState.Shown({ item }) })
    },
    FailedFetchItem: ($, { id, reason }) =>
      id !== $.model.selected ? $.model : $.evolve({ item: ItemState.Failed({ id, reason }) }),
    ClickedRetryItem: ($) => {
      const id = $.model.selected
      return id === null ? $.model : $.evolve({ item: ItemState.Loading({ id }) }).run(FetchItem.make({ id }))
    }
  },
  view: (h, model) => {
    const hitList = (hits: ReadonlyArray<typeof Hit.Type>) =>
      h.ul.children(hits.map((hit) =>
        h.li.key(String(hit.id)).children(
          h.button.attr("data-testid", "hit")
            .on("click", HelpMessage.ClickedHit({ id: hit.id }))
            .children(`${model.selected === hit.id ? "> " : ""}${hit.name}`)
        )
      ))
    const results = model.results
    return h.div(
      h.label.children(
        "Search help ",
        h.input.attr("data-testid", "query").attr("type", "search").value(model.query)
          .on("input", ({ value }) => HelpMessage.UpdatedQuery({ query: value }))
      ),
      h.div.attr("data-testid", "results").children(
        results._tag === "Short" && h.p.children(`too short: ${results.q}`),
        results._tag === "Searching" && h.p.children("searching…"),
        results._tag === "Searching" && results.shownFor !== "" &&
          h.p.children(`${results.hits.length} results for ${results.shownFor}`),
        results._tag === "Searching" && hitList(results.hits),
        results._tag === "Found" && h.p.children(`${results.hits.length} results for ${results.q}`),
        results._tag === "Found" && hitList(results.hits),
        results._tag === "Failed" && h.p.attr("role", "alert").children(`search failed: ${results.reason}`)
      ),
      h.section.attr("data-testid", "item").children(
        ItemState.match(model.item, {
          Nothing: () => h.p.children("pick a result"),
          Loading: () => h.p.children("loading…"),
          Shown: ({ item }) => h.div(h.h2.children(item.name), h.p.children(item.blurb)),
          Missing: ({ id }) => h.p.children(`item ${id} not found`),
          Failed: ({ reason }) =>
            h.div(
              h.p.attr("role", "alert").children(`failed: ${reason}`),
              h.button.attr("data-testid", "retry-item").on("click", HelpMessage.ClickedRetryItem())
                .children("retry")
            )
        })
      )
    )
  }
})

/** The Commands the help page issues: the App provides them. */
export const helpCommands = Layer.mergeAll(SearchHelp.layer, FetchItem.layer)
