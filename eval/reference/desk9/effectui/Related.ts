import { Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Search } from "./server.ts"
import { shown } from "./shown.ts"

const Msg = UiSchema.TaggedEnum({ ClickedHit: { id: Schema.Number } })
const Events = UiSchema.TaggedEnum({ Opened: { id: Schema.Number } })

/** help related to an issue: the first hits of a search for its title */
export const Related = Html.component({
  name: "Related",
  props: Schema.Struct({ title: Schema.String }),
  model: Schema.Struct({}),
  message: Msg,
  events: Events,
  queries: { hits: { query: Search, args: ({ props }) => ({ q: props.title }), dropPrevious: true } }
}).make({
  init: () => ({}),
  update: { ClickedHit: ($, { id }) => $.emit(Events.Opened({ id })) },
  view: (h) => {
    const hits = shown(h.queries.hits)
    return h.div.attr("data-testid", "related").children(
      hits === "loading" ? h.p("finding related help")
        : "error" in hits ? h.p(`related help failed: ${hits.error}`)
        : hits.value.length === 0 ? h.p("no related help")
        : h.ul(hits.value.slice(0, 3).map((hit) =>
          h.li.key(String(hit.id)).children(
            h.button.attr("data-testid", "related-hit").on("click", Msg.ClickedHit({ id: hit.id })).children(hit.name)
          )
        ))
    )
  }
}).pipe(Component.provide(Search.layer))
