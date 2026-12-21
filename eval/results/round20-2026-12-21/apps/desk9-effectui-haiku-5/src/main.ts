import { Layer, Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HelpLayers, HelpPage } from "./HelpPage.ts"
import { IssuesLayers, IssuesPage } from "./IssuesPage.ts"
import { SettingsLayers, SettingsPage } from "./SettingsPage.ts"

const Page = Schema.Literals(["issues", "help", "settings"])

const AppModel = Schema.Struct({
  page: Page,
  // The open issues count the tab shows: null until the open list has loaded once.
  openCount: Schema.NullOr(Schema.Number),
  // What the help page starts with: empty from its tab, the related hit's query otherwise.
  helpStart: Schema.Struct({ query: Schema.String, hitId: Schema.NullOr(Schema.Number) })
})

const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { page: Page },
  ChangedOpenCount: { count: Schema.Number },
  RequestedHelpSearch: { query: Schema.String, hitId: Schema.Number }
})

const AppNoDeps = Html.component({
  name: "App",
  model: AppModel,
  message: AppMessage
}).make({
  init: () => ({
    page: "issues",
    openCount: null,
    helpStart: { query: "", hitId: null }
  }),
  update: {
    ClickedTab: ($, { page }) =>
      page === $.model.page
        ? $.model
        : $.evolve({ page, helpStart: { query: "", hitId: null } }),

    ChangedOpenCount: ($, { count }) => $.evolve({ openCount: count }),

    RequestedHelpSearch: ($, { query, hitId }) =>
      $.evolve({ page: "help", helpStart: { query, hitId } })
  },
  view: (h, model) =>
    h.div.children(
      h.nav.attr("aria-label", "Pages").children(
        h.button.attr("data-testid", "tab-issues")
          .on("click", AppMessage.ClickedTab({ page: "issues" }))
          .children(model.openCount === null ? "Issues" : `Issues (${model.openCount})`),
        h.button.attr("data-testid", "tab-help")
          .on("click", AppMessage.ClickedTab({ page: "help" }))
          .children("Help"),
        h.button.attr("data-testid", "tab-settings")
          .on("click", AppMessage.ClickedTab({ page: "settings" }))
          .children("Settings")
      ),
      // Only the open page is on screen. Leaving a page unmounts it, which discards its state.
      h.main.children(
        model.page === "issues"
          ? IssuesPage(h, {
            onEmit: {
              ChangedOpenCount: (event) => AppMessage.ChangedOpenCount({ count: event.count }),
              RequestedHelpSearch: (event) =>
                AppMessage.RequestedHelpSearch({ query: event.query, hitId: event.hitId })
            }
          })
          : null,
        model.page === "help" ? HelpPage(h, { props: model.helpStart }) : null,
        model.page === "settings" ? SettingsPage(h, {}) : null
      )
    )
})

export const App = AppNoDeps.pipe(
  Component.provide(Layer.mergeAll(...IssuesLayers, ...HelpLayers, ...SettingsLayers))
)
