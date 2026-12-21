import { Layer, Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HelpPage, helpCommands } from "./HelpPage"
import { IssuesPage, issuesCommands } from "./IssuesPage"
import { SettingsPage, settingsCommands } from "./SettingsPage"

const Page = Schema.Literals(["issues", "help", "settings"])
const Seed = Schema.Struct({ query: Schema.String, id: Schema.Number })

const AppModel = Schema.Struct({
  page: Page,
  /** the open issues' count, null until they have loaded once */
  openCount: Schema.NullOr(Schema.Number),
  /** what a related-help link asked the help page to open with */
  helpSeed: Schema.NullOr(Seed)
})

const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { page: Page },
  CountedOpenIssues: { count: Schema.Number },
  OpenedRelatedHelp: { query: Schema.String, id: Schema.Number }
})

/**
 * The root: three tabs, one page on screen. A page that is left is discarded.
 * The root provides the Commands of all three pages, so it requires nothing.
 */
export const App = Html.component({
  name: "App",
  model: AppModel,
  message: AppMessage
}).make({
  init: () => ({ page: "issues", openCount: null, helpSeed: null }),
  update: {
    ClickedTab: ($, { page }) =>
      page === $.model.page ? $.model : $.evolve({ page, helpSeed: null }),
    CountedOpenIssues: ($, { count }) => $.evolve({ openCount: count }),
    OpenedRelatedHelp: ($, { query, id }) => $.evolve({ page: "help", helpSeed: { query, id } })
  },
  view: (h, model) =>
    h.div(
      h.nav.children(
        h.button.attr("data-testid", "tab-issues").on("click", AppMessage.ClickedTab({ page: "issues" }))
          .children(model.openCount === null ? "Issues" : `Issues (${model.openCount})`),
        h.button.attr("data-testid", "tab-help").on("click", AppMessage.ClickedTab({ page: "help" }))
          .children("Help"),
        h.button.attr("data-testid", "tab-settings").on("click", AppMessage.ClickedTab({ page: "settings" }))
          .children("Settings")
      ),
      h.main.children(
        model.page === "issues" && IssuesPage(h, {
          onEmit: {
            CountedOpenIssues: ({ count }) => AppMessage.CountedOpenIssues({ count }),
            OpenedRelatedHelp: ({ query, id }) => AppMessage.OpenedRelatedHelp({ query, id })
          }
        }),
        model.page === "help" && HelpPage(h, { props: { seed: model.helpSeed } }),
        model.page === "settings" && SettingsPage(h, {})
      )
    )
}).pipe(Component.provide(Layer.mergeAll(issuesCommands, helpCommands, settingsCommands)))
