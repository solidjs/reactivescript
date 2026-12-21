// The issue desk: three pages behind a row of tabs. Only the open page is
// mounted; leaving a page discards it, so opening it again starts it over.
import { Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Api } from "./Api.ts"
import { HelpPage } from "./HelpPage.ts"
import { IssuesPage } from "./IssuesPage.ts"
import { SettingsPage } from "./SettingsPage.ts"

const Tab = Schema.Literals(["issues", "help", "settings"])
type Tab = typeof Tab.Type

export const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { tab: Tab },
  CountedOpenIssues: { count: Schema.Number },
  RequestedRelatedHelp: { query: Schema.String, hitId: Schema.Number }
})

const AppModel = Schema.Struct({
  tab: Tab,
  // Part of the page's key: bumping it mounts a fresh page.
  generation: Schema.Number,
  // The last open-issue count the issues page showed; `null` until the open
  // issues have loaded once.
  openCount: Schema.NullOr(Schema.Number),
  // What the help page starts with.
  help: Schema.Struct({ initialQuery: Schema.String, initialHit: Schema.NullOr(Schema.Number) })
})

const tabs: ReadonlyArray<{ readonly tab: Tab; readonly label: string }> = [
  { tab: "issues", label: "Issues" },
  { tab: "help", label: "Help" },
  { tab: "settings", label: "Settings" }
]

const AppNoDeps = Html.component({
  name: "App",
  model: AppModel,
  message: AppMessage
}).make({
  init: () => ({
    tab: "issues" as const,
    generation: 0,
    openCount: null,
    help: { initialQuery: "", initialHit: null }
  }),
  update: {
    ClickedTab: ($, { tab }) =>
      tab === $.model.tab
        ? $.model
        : $.evolve({
          tab,
          generation: (n) => n + 1,
          help: { initialQuery: "", initialHit: null }
        }),
    CountedOpenIssues: ($, { count }) => $.evolve({ openCount: count }),
    RequestedRelatedHelp: ($, { hitId, query }) =>
      $.evolve({
        tab: "help",
        generation: (n) => n + 1,
        help: { initialQuery: query, initialHit: hitId }
      })
  },
  view: (h, model) => {
    const key = `${model.tab}:${model.generation}`
    return h.div.class("desk").children(
      h.nav.attr("role", "tablist").attr("aria-label", "Pages").children(
        tabs.map(({ label, tab }) =>
          h.button.key(tab).attr("type", "button").attr("role", "tab")
            .attr("data-testid", `tab-${tab}`)
            .attr("aria-selected", model.tab === tab ? "true" : "false")
            .on("click", AppMessage.ClickedTab({ tab }))
            .children(tab === "issues" && model.openCount !== null ? `${label} (${model.openCount})` : label)
        )
      ),
      h.main.attr("role", "tabpanel").children(
        model.tab === "issues"
          ? IssuesPage(h, {
            key,
            onEmit: {
              CountedOpenIssues: ({ count }) => AppMessage.CountedOpenIssues({ count }),
              RequestedRelatedHelp: ({ hitId, query }) => AppMessage.RequestedRelatedHelp({ query, hitId })
            }
          })
          : model.tab === "help"
          ? HelpPage(h, { key, props: model.help })
          : SettingsPage(h, { key })
      )
    )
  }
})

export const App = AppNoDeps.pipe(Component.provide(Api.layer))
