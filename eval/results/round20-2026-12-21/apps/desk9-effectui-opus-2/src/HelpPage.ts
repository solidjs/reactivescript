import { Effect, Layer, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as api from "./api.js"
import { call } from "./backend.ts"

export const Hit = Schema.Struct({ id: Schema.Number, name: Schema.String })
export type Hit = typeof Hit.Type
const Item = Schema.Struct({ id: Schema.Number, name: Schema.String, blurb: Schema.String })

const SearchState = UiSchema.TaggedEnum({
  Idle: {},
  Searching: {},
  Failed: { message: Schema.String },
  Done: {}
})

const ItemState = UiSchema.TaggedEnum({
  NoItem: {},
  LoadingItem: { id: Schema.Number },
  LoadedItem: { item: Item },
  MissingItem: { id: Schema.Number },
  FailedItem: { id: Schema.Number, message: Schema.String }
})

const HelpModel = Schema.Struct({
  query: Schema.String,
  search: SearchState,
  searchSeq: Schema.Number,
  /** The results on screen, kept while a newer search runs. */
  shown: Schema.NullOr(Schema.Struct({ q: Schema.String, hits: Schema.Array(Hit) })),
  selected: Schema.NullOr(Schema.Number),
  item: ItemState,
  itemSeq: Schema.Number
})
type HelpModel = typeof HelpModel.Type

export const HelpMessage = UiSchema.TaggedEnum({
  UpdatedQuery: { query: Schema.String },
  SucceededSearch: { seq: Schema.Number, q: Schema.String, hits: Schema.Array(Hit) },
  FailedSearch: { seq: Schema.Number, message: Schema.String },
  ClickedHit: { id: Schema.Number },
  ClickedRetryItem: {},
  SucceededFetchItem: { seq: Schema.Number, id: Schema.Number, item: Schema.NullOr(Item) },
  FailedFetchItem: { seq: Schema.Number, id: Schema.Number, message: Schema.String }
})

// A newer search interrupts the older one, so answers never arrive out of order.
class SearchHelp extends Command.Service<SearchHelp>()("help/SearchHelp", {
  args: { seq: Schema.Number, q: Schema.String },
  success: HelpMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(({ q, seq }) =>
    call(() => api.search(q)).pipe(Effect.match({
      onSuccess: (hits) => HelpMessage.SucceededSearch({ seq, q, hits }),
      onFailure: (message) => HelpMessage.FailedSearch({ seq, message })
    }))
  )
}

class FetchHelpItem extends Command.Service<FetchHelpItem>()("help/FetchHelpItem", {
  args: { seq: Schema.Number, id: Schema.Number },
  success: HelpMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(({ id, seq }) =>
    call(() => api.fetchItem(id)).pipe(Effect.match({
      onSuccess: (item) => HelpMessage.SucceededFetchItem({ seq, id, item }),
      onFailure: (message) => HelpMessage.FailedFetchItem({ seq, id, message })
    }))
  )
}

export const HelpLayer = Layer.mergeAll(SearchHelp.layer, FetchHelpItem.layer)

const MIN_QUERY = 2

export const HelpPage = Html.component({
  name: "HelpPage",
  props: Schema.Struct({
    /** The query to start with: empty from the tab, an issue's title from related help. */
    query: Schema.String,
    /** The hit to start selected. */
    pick: Schema.NullOr(Schema.Number)
  }),
  model: HelpModel,
  message: HelpMessage
}).make({
  init: ($) => {
    const { pick, query } = $.props
    const searching = query.length >= MIN_QUERY
    const start = $.set({
      query,
      search: searching ? SearchState.Searching() : SearchState.Idle(),
      searchSeq: 0,
      shown: null,
      selected: pick,
      item: pick === null ? ItemState.NoItem() : ItemState.LoadingItem({ id: pick }),
      itemSeq: 0
    })
    const withSearch = searching ? start.run(SearchHelp.make({ seq: 0, q: query })) : start
    return pick === null ? withSearch : withSearch.run(FetchHelpItem.make({ seq: 0, id: pick }))
  },
  update: {
    UpdatedQuery: ($, { query }) => {
      const seq = $.model.searchSeq + 1
      if (query.length < MIN_QUERY) {
        return $.evolve({ query, search: SearchState.Idle(), searchSeq: seq, shown: null })
      }
      return $.evolve({ query, search: SearchState.Searching(), searchSeq: seq })
        .run(SearchHelp.make({ seq, q: query }))
    },
    SucceededSearch: ($, { hits, q, seq }) =>
      seq !== $.model.searchSeq ? $.model : $.evolve({ search: SearchState.Done(), shown: { q, hits } }),
    FailedSearch: ($, { message, seq }) =>
      seq !== $.model.searchSeq ? $.model : $.evolve({ search: SearchState.Failed({ message }), shown: null }),
    ClickedHit: ($, { id }) => {
      if ($.model.selected === id && $.model.item._tag !== "FailedItem") return $.model
      const seq = $.model.itemSeq + 1
      return $.evolve({ selected: id, item: ItemState.LoadingItem({ id }), itemSeq: seq })
        .run(FetchHelpItem.make({ seq, id }))
    },
    ClickedRetryItem: ($) => {
      const id = $.model.selected
      if (id === null) return $.model
      const seq = $.model.itemSeq + 1
      return $.evolve({ item: ItemState.LoadingItem({ id }), itemSeq: seq })
        .run(FetchHelpItem.make({ seq, id }))
    },
    SucceededFetchItem: ($, { id, item, seq }) =>
      seq !== $.model.itemSeq
        ? $.model
        : $.evolve({ item: item === null ? ItemState.MissingItem({ id }) : ItemState.LoadedItem({ item }) }),
    FailedFetchItem: ($, { id, message, seq }) =>
      seq !== $.model.itemSeq ? $.model : $.evolve({ item: ItemState.FailedItem({ id, message }) })
  },
  view: (h, model) => {
    const results = (m: HelpModel) => {
      if (m.query.length === 0) return []
      if (m.query.length < MIN_QUERY) return [h.p(`too short: ${m.query}`)]
      if (m.search._tag === "Failed") return [h.p.attr("role", "alert").children(`search failed: ${m.search.message}`)]
      const shown = m.shown
      return [
        m.search._tag === "Searching" && h.p.attr("role", "status").children("searching…"),
        shown !== null && h.p(`${shown.hits.length} results for ${shown.q}`),
        shown !== null && h.ul.attr("aria-busy", m.search._tag === "Searching" ? "true" : "false").children(
          shown.hits.map((hit) =>
            h.li.key(String(hit.id)).children(
              h.button.attrs({
                type: "button",
                "data-testid": "hit",
                "aria-pressed": hit.id === m.selected ? "true" : "false"
              }).on("click", HelpMessage.ClickedHit({ id: hit.id }))
                .children(hit.id === m.selected ? `> ${hit.name}` : hit.name)
            )
          )
        )
      ]
    }
    const item = model.item
    return h.section.attr("aria-label", "Help").children(
      h.input.attrs({ "data-testid": "query", type: "search", "aria-label": "Search help" })
        .value(model.query)
        .on("input", ({ value }) => HelpMessage.UpdatedQuery({ query: value })),
      h.div.attr("data-testid", "results").children(...results(model)),
      h.div.attrs({ "data-testid": "item", "aria-live": "polite" }).children(
        item._tag === "FailedItem"
          ? h.span.attr("role", "alert").children(`failed: ${item.message}`)
          : item._tag === "NoItem"
          ? "pick a result"
          : item._tag === "LoadingItem"
          ? "loading…"
          : item._tag === "LoadedItem"
          ? h.article(h.h3(item.item.name), h.p(item.item.blurb))
          : `item ${item.id} not found`
      ),
      item._tag === "FailedItem" &&
        h.button.attrs({ type: "button", "data-testid": "retry-item" })
          .on("click", HelpMessage.ClickedRetryItem())
          .children("retry")
    )
  }
})
