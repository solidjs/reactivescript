import { Effect, Layer, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as Api from "./api.js"
import { attempt } from "./shared.js"

const Hit = Schema.Struct({ id: Schema.Number, name: Schema.String })
const Item = Schema.Struct({ id: Schema.Number, name: Schema.String, blurb: Schema.String })

const HelpMessage = UiSchema.TaggedEnum({
  UpdatedQuery: { query: Schema.String },
  LoadedSearch: { query: Schema.String, hits: Schema.Array(Hit) },
  FailedSearch: { query: Schema.String, reason: Schema.String },
  ClickedHit: { id: Schema.Number },
  LoadedItem: { id: Schema.Number, item: Schema.NullOr(Item) },
  FailedItem: { id: Schema.Number, reason: Schema.String },
  ClickedRetryItem: {}
})

const HelpModel = Schema.Struct({
  query: Schema.String,
  searching: Schema.Boolean,
  searchError: Schema.String,
  hits: Schema.Array(Hit),
  selected: Schema.NullOr(Schema.Number),
  itemStatus: Schema.Literals(["idle", "loading", "ready", "missing", "failed"]),
  item: Schema.NullOr(Item),
  itemError: Schema.String
})
type HelpModelT = typeof HelpModel.Type

const emptyHelp: HelpModelT = {
  query: "",
  searching: false,
  searchError: "",
  hits: [],
  selected: null,
  itemStatus: "idle",
  item: null,
  itemError: ""
}

// Reads of what is on screen: a newer request replaces one still in the air.
class SearchHelp extends Command.Service<SearchHelp>()("help/SearchHelp", {
  args: { query: Schema.String },
  success: HelpMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ query }) =>
    attempt(() => Api.search(query)).pipe(Effect.match({
      onSuccess: (hits) => HelpMessage.LoadedSearch({ query, hits }),
      onFailure: (reason) => HelpMessage.FailedSearch({ query, reason })
    }))
  ))
}

class FetchItem extends Command.Service<FetchItem>()("help/FetchItem", {
  args: { id: Schema.Number },
  success: HelpMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ id }) =>
    attempt(() => Api.fetchItem(id)).pipe(Effect.match({
      onSuccess: (item) => HelpMessage.LoadedItem({ id, item }),
      onFailure: (reason) => HelpMessage.FailedItem({ id, reason })
    }))
  ))
}

export const HelpLayers = Layer.mergeAll(SearchHelp.layer, FetchItem.layer)

export const HelpPage = Html.component({
  name: "HelpPage",
  props: Schema.Struct({
    // Set when a related hit on the issues page opens this page.
    start: Schema.NullOr(Schema.Struct({ query: Schema.String, id: Schema.Number }))
  }),
  model: HelpModel,
  message: HelpMessage
}).make({
  init: ($) => {
    const start = $.props.start
    if (start === null) return $.set(emptyHelp)
    return $.set({
      ...emptyHelp,
      query: start.query,
      searching: true,
      selected: start.id,
      itemStatus: "loading"
    }).run(SearchHelp.make({ query: start.query }), FetchItem.make({ id: start.id }))
  },
  update: {
    UpdatedQuery: ($, { query }) => {
      if (query.length < 2) {
        return $.evolve({ query, searching: false, searchError: "", hits: [] })
      }
      return $.evolve({ query, searching: true, searchError: "" }).run(SearchHelp.make({ query }))
    },

    LoadedSearch: ($, { query, hits }) =>
      query !== $.model.query
        ? $.model
        : $.evolve({ searching: false, searchError: "", hits: [...hits] }),

    FailedSearch: ($, { query, reason }) =>
      query !== $.model.query
        ? $.model
        : $.evolve({ searching: false, searchError: reason, hits: [] }),

    ClickedHit: ($, { id }) =>
      $.evolve({ selected: id, itemStatus: "loading", item: null, itemError: "" })
        .run(FetchItem.make({ id })),

    LoadedItem: ($, { id, item }) => {
      if ($.model.selected !== id) return $.model
      return item === null
        ? $.evolve({ itemStatus: "missing", item: null })
        : $.evolve({ itemStatus: "ready", item })
    },

    FailedItem: ($, { id, reason }) =>
      $.model.selected !== id
        ? $.model
        : $.evolve({ itemStatus: "failed", item: null, itemError: reason }),

    ClickedRetryItem: ($) => {
      const id = $.model.selected
      if (id === null) return $.model
      return $.evolve({ itemStatus: "loading", itemError: "" }).run(FetchItem.make({ id }))
    }
  },
  view: (h, m) =>
    h.div.children(
      h.label.children(
        "Search help",
        h.input.attr("data-testid", "query").value(m.query)
          .on("input", ({ value }) => HelpMessage.UpdatedQuery({ query: value }))
      ),
      h.section.attr("data-testid", "results").children(
        m.query.length === 1 && h.p(`too short: ${m.query}`),
        m.query.length >= 2 && m.searching && h.p("searching…"),
        m.query.length >= 2 && !m.searching && m.searchError !== "" && h.p(`search failed: ${m.searchError}`),
        m.query.length >= 2 && !m.searching && m.searchError === "" && h.p(`${m.hits.length} results for ${m.query}`),
        m.query.length >= 2 && h.ul.children(m.hits.map((hit) =>
          h.li.key(String(hit.id)).children(
            h.button.attr("data-testid", "hit")
              .on("click", HelpMessage.ClickedHit({ id: hit.id }))
              .children(`${m.selected === hit.id ? "> " : ""}${hit.name}`)
          )
        ))
      ),
      h.section.attr("data-testid", "item").children(
        m.itemStatus === "idle" && h.p("pick a result"),
        m.itemStatus === "loading" && h.p("loading…"),
        m.itemStatus === "missing" && h.p(`item ${m.selected} not found`),
        m.itemStatus === "failed" && h.div.children(
          h.p(`failed: ${m.itemError}`),
          h.button.attr("data-testid", "retry-item").on("click", HelpMessage.ClickedRetryItem()).children("Retry")
        ),
        m.itemStatus === "ready" && m.item !== null && h.div.children(
          h.h2(m.item.name),
          h.p(m.item.blurb)
        )
      )
    )
})
