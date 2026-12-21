import { Layer, Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HelpLayers, HelpPage } from "./help.js"
import { IssuesEvents, IssuesLayers, IssuesPage } from "./issues.js"
import { SettingsLayers, SettingsPage } from "./settings.js"

const Page = Schema.Literals(["issues", "help", "settings"])

const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { page: Page },
  CountedOpenIssues: { count: Schema.Number },
  OpenedRelatedHelp: { query: Schema.String, id: Schema.Number }
})

const AppModel = Schema.Struct({
  page: Page,
  openCount: Schema.NullOr(Schema.Number),
  helpStart: Schema.NullOr(Schema.Struct({ query: Schema.String, id: Schema.Number }))
})

/**
 * The issue desk root. Each page is a child rendered only while it is open,
 * so leaving a page discards it; the open count and the help jump are the
 * only things that outlive a page, and they live here.
 */
export const App = Html.component({
  name: "App",
  model: AppModel,
  message: AppMessage
}).make({
  init: ($) => $.set({ page: "issues", openCount: null, helpStart: null }),
  update: {
    ClickedTab: ($, { page }) =>
      page === $.model.page ? $.model : $.evolve({ page, helpStart: null }),
    CountedOpenIssues: ($, { count }) => $.evolve({ openCount: count }),
    OpenedRelatedHelp: ($, { query, id }) =>
      $.evolve({ page: "help", helpStart: { query, id } })
  },
  view: (h, m) =>
    h.div.children(
      h.nav.children(
        h.button.attr("data-testid", "tab-issues")
          .on("click", AppMessage.ClickedTab({ page: "issues" }))
          .children(m.openCount === null ? "Issues" : `Issues (${m.openCount})`),
        h.button.attr("data-testid", "tab-help")
          .on("click", AppMessage.ClickedTab({ page: "help" }))
          .children("Help"),
        h.button.attr("data-testid", "tab-settings")
          .on("click", AppMessage.ClickedTab({ page: "settings" }))
          .children("Settings")
      ),
      m.page === "issues"
        ? IssuesPage(h, {
          onEmit: {
            OpenCountChanged: (event) => AppMessage.CountedOpenIssues({ count: event.count }),
            OpenedRelatedHelp: (event) => AppMessage.OpenedRelatedHelp({ query: event.query, id: event.id })
          }
        })
        : m.page === "help"
        ? HelpPage(h, { props: { start: m.helpStart } })
        : SettingsPage(h, {})
    )
}).pipe(Component.provide(Layer.mergeAll(IssuesLayers, HelpLayers, SettingsLayers)))
