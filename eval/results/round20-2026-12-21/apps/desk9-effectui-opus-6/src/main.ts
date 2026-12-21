import { Layer, Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HelpPage } from "./pages/HelpPage.ts"
import { IssuesPage } from "./pages/IssuesPage.ts"
import { SettingsPage } from "./pages/SettingsPage.ts"

const Tab = Schema.Literals(["issues", "help", "settings"])
type Tab = typeof Tab.Type

export const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { tab: Tab },
  CountedOpenIssues: { count: Schema.Number },
  RequestedHelp: { query: Schema.String, hitId: Schema.Number }
})

export const AppModel = Schema.Struct({
  tab: Tab,
  /** The last open-issue count the issues page reported; `null` until the open issues first load. */
  openCount: Schema.NullOr(Schema.Number),
  /** Where the help page starts, and a generation that remounts it from there. */
  help: Schema.Struct({
    generation: Schema.Number,
    query: Schema.String,
    hitId: Schema.NullOr(Schema.Number)
  })
})

const tabs: ReadonlyArray<{ readonly tab: Tab; readonly label: string }> = [
  { tab: "issues", label: "Issues" },
  { tab: "help", label: "Help" },
  { tab: "settings", label: "Settings" }
]

export const App = Html.component({
  name: "App",
  model: AppModel,
  message: AppMessage
}).make({
  init: () => ({ tab: "issues" as const, openCount: null, help: { generation: 0, query: "", hitId: null } }),
  update: {
    ClickedTab: ($, { tab }) => {
      const { help } = $.model
      if (tab === "help") {
        // The help tab always opens the page empty.
        if ($.model.tab === "help" && help.query === "" && help.hitId === null) return $.model
        return $.evolve({ tab, help: { generation: help.generation + 1, query: "", hitId: null } })
      }
      return tab === $.model.tab ? $.model : $.evolve({ tab })
    },
    CountedOpenIssues: ($, { count }) => $.evolve({ openCount: count }),
    RequestedHelp: ($, { hitId, query }) =>
      $.evolve({ tab: "help", help: ({ generation }) => ({ generation: generation + 1, query, hitId }) })
  },
  view: (h, model) =>
    h.div.class("desk").children(
      h.nav.attr("aria-label", "Pages").children(
        tabs.map(({ label, tab }) =>
          h.button.key(tab).attr("type", "button").attr("data-testid", `tab-${tab}`)
            .attr("aria-current", model.tab === tab ? "page" : "false")
            .on("click", AppMessage.ClickedTab({ tab }))
            .children(tab === "issues" && model.openCount !== null ? `${label} (${model.openCount})` : label)
        )
      ),
      h.main(
        model.tab === "issues"
          ? IssuesPage(h, {
            key: "issues",
            onEmit: {
              CountedOpenIssues: ({ count }) => AppMessage.CountedOpenIssues({ count }),
              RequestedHelp: ({ hitId, query }) => AppMessage.RequestedHelp({ query, hitId })
            }
          })
          : model.tab === "help"
          ? HelpPage(h, {
            key: `help:${model.help.generation}`,
            props: { initialQuery: model.help.query, initialHit: model.help.hitId }
          })
          : SettingsPage(h, { key: "settings" })
      )
    )
}).pipe(Component.provide(Layer.empty))

// The page components provide their own domain Layers; the harness mounts
// `App` with `BrowserHost.mount(App, {}, container)` and launches the Layer.
