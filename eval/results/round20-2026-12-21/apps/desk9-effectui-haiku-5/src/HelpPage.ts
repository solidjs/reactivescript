import { Effect, Schema } from "effect"
import { Command, Mount, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as Api from "./api.js"
import { call } from "./backend.ts"

const HitData = Schema.Struct({ id: Schema.Number, name: Schema.String })
const ItemData = Schema.Struct({ id: Schema.Number, name: Schema.String, blurb: Schema.String })

const HelpModel = Schema.Struct({
  query: Schema.String,
  results: Schema.Struct({
    status: Schema.Literals(["idle", "tooShort", "searching", "loaded", "failed"]),
    q: Schema.String,
    hits: Schema.Array(HitData),
    error: Schema.NullOr(Schema.String)
  }),
  selected: Schema.NullOr(Schema.Number),
  pane: Schema.Struct({
    status: Schema.Literals(["idle", "loading", "loaded", "notFound", "failed"]),
    item: Schema.NullOr(ItemData),
    error: Schema.NullOr(Schema.String)
  })
})

const HelpMessage = UiSchema.TaggedEnum({
  OpenedHelpPage: {},
  ChangedQuery: { query: Schema.String },
  SucceededSearch: { q: Schema.String, hits: Schema.Array(HitData) },
  FailedSearch: { q: Schema.String, reason: Schema.String },
  ClickedHit: { id: Schema.Number },
  SucceededFetchItem: { id: Schema.Number, item: Schema.NullOr(ItemData) },
  FailedFetchItem: { id: Schema.Number, reason: Schema.String },
  ClickedRetryItem: {}
})

class SearchHelp extends Command.Service<SearchHelp>()("help/SearchHelp", {
  args: { q: Schema.String },
  success: HelpMessage
}) {
  static readonly layer = this.toLayer(({ q }) =>
    call(() => Api.search(q)).pipe(Effect.match({
      onSuccess: (hits) => HelpMessage.SucceededSearch({ q, hits }),
      onFailure: (reason) => HelpMessage.FailedSearch({ q, reason })
    })))
}

class FetchHelpItem extends Command.Service<FetchHelpItem>()("help/FetchHelpItem", {
  args: { id: Schema.Number },
  success: HelpMessage
}) {
  static readonly layer = this.toLayer(({ id }) =>
    call(() => Api.fetchItem(id)).pipe(Effect.match({
      onSuccess: (item) => HelpMessage.SucceededFetchItem({ id, item }),
      onFailure: (reason) => HelpMessage.FailedFetchItem({ id, reason })
    })))
}

/** The layers this page's Commands need. The app provides them. */
export const HelpLayers = [SearchHelp.layer, FetchHelpItem.layer] as const

const PageOpened = Mount.make("HelpPageOpened", {}, () => Effect.void)

/** Short queries ask nothing: none, or one character. */
const resultsFor = (query: string) => {
  if (query.length === 0) return { status: "idle", q: "", hits: [], error: null } as const
  if (query.length === 1) return { status: "tooShort", q: query, hits: [], error: null } as const
  return { status: "searching", q: query, hits: [], error: null } as const
}

export const HelpPage = Html.component({
  name: "HelpPage",
  // The tab opens the page empty. A related hit opens it with its query and the hit selected.
  props: Schema.Struct({ query: Schema.String, hitId: Schema.NullOr(Schema.Number) }),
  model: HelpModel,
  message: HelpMessage
}).make({
  init: ($) => {
    const { query, hitId } = $.props
    return {
      query,
      results: resultsFor(query),
      selected: hitId,
      pane: hitId === null ? { status: "idle", item: null, error: null } : { status: "loading", item: null, error: null }
    }
  },
  update: {
    OpenedHelpPage: ($) => {
      const { query, selected } = $.model
      if (query.length >= 2 && selected !== null) {
        return $.run(SearchHelp.make({ q: query }), FetchHelpItem.make({ id: selected }))
      }
      if (query.length >= 2) return $.run(SearchHelp.make({ q: query }))
      if (selected !== null) return $.run(FetchHelpItem.make({ id: selected }))
      return $.model
    },

    ChangedQuery: ($, { query }) => {
      if (query.length < 2) return $.evolve({ query, results: resultsFor(query) })
      return $.evolve({
        query,
        results: { status: "searching", q: $.model.results.q, hits: $.model.results.hits, error: null }
      }).run(SearchHelp.make({ q: query }))
    },

    SucceededSearch: ($, { q, hits }) =>
      q !== $.model.query
        ? $.model
        : $.evolve({ results: { status: "loaded", q, hits, error: null } }),

    FailedSearch: ($, { q, reason }) =>
      q !== $.model.query
        ? $.model
        : $.evolve({ results: { status: "failed", q, hits: [], error: reason } }),

    ClickedHit: ($, { id }) =>
      $.evolve({
        selected: id,
        pane: { status: "loading", item: null, error: null }
      }).run(FetchHelpItem.make({ id })),

    SucceededFetchItem: ($, { id, item }) => {
      if (id !== $.model.selected) return $.model
      return item === null
        ? $.evolve({ pane: { status: "notFound", item: null, error: null } })
        : $.evolve({ pane: { status: "loaded", item, error: null } })
    },

    FailedFetchItem: ($, { id, reason }) =>
      id !== $.model.selected
        ? $.model
        : $.evolve({ pane: { status: "failed", item: null, error: reason } }),

    ClickedRetryItem: ($) => {
      const id = $.model.selected
      return id === null
        ? $.model
        : $.evolve({ pane: { status: "loading", item: null, error: null } }).run(FetchHelpItem.make({ id }))
    }
  },
  view: (h, model) => {
    const { results, selected, pane } = model

    const resultsBody = results.status === "tooShort"
      ? h.p(`too short: ${results.q}`)
      : results.status === "searching"
      ? [h.p("searching…"), results.hits.length === 0 ? null : hitList(h, results.hits, selected)]
      : results.status === "loaded"
      ? [h.p(`${results.hits.length} results for ${results.q}`), hitList(h, results.hits, selected)]
      : results.status === "failed"
      ? h.p.attr("role", "alert").children(`search failed: ${results.error}`)
      : null

    const paneBody = selected === null
      ? h.p("pick a result")
      : pane.status === "loading"
      ? h.p("loading…")
      : pane.status === "loaded" && pane.item !== null
      ? h.div(h.h2(pane.item.name), h.p(pane.item.blurb))
      : pane.status === "notFound"
      ? h.p(`item ${selected} not found`)
      : pane.status === "failed"
      ? h.div(
        h.p.attr("role", "alert").children(`failed: ${pane.error}`),
        h.button.attr("data-testid", "retry-item")
          .on("click", HelpMessage.ClickedRetryItem())
          .children("retry")
      )
      : null

    return h.section.attr("data-testid", "help-page")
      .onMount(PageOpened().pipe(Mount.map(() => HelpMessage.OpenedHelpPage())))
      .children(
        h.input.attr("data-testid", "query")
          .attr("aria-label", "Search help")
          .value(model.query)
          .on("input", ({ value }) => HelpMessage.ChangedQuery({ query: value })),
        h.div.attr("data-testid", "results").children(resultsBody),
        h.div.attr("data-testid", "item").children(paneBody)
      )
  }
})

const hitList = (
  h: Html.H<typeof HelpMessage.Type>,
  hits: ReadonlyArray<typeof HitData.Type>,
  selected: number | null
) =>
  h.ul(hits.map((hit) =>
    h.li.key(String(hit.id)).attr("data-testid", "hit")
      .on("click", HelpMessage.ClickedHit({ id: hit.id }))
      .children(selected === hit.id ? `> ${hit.name}` : hit.name)
  ))
