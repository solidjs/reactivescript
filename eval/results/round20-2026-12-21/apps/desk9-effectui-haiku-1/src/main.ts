import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { IssuesPage } from "./issues.ts"
import { HelpPage } from "./help.ts"
import { SettingsPage } from "./settings.ts"

const Page = Schema.Literals(["issues", "help", "settings"])

const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { page: Page },
  ReportedOpenCount: { count: Schema.Number },
  OpenedHelp: { query: Schema.String, id: Schema.Number }
})

const AppModel = Schema.Struct({
  page: Page,
  openCount: Schema.NullOr(Schema.Number),
  helpStart: Schema.Struct({ query: Schema.String, pick: Schema.NullOr(Schema.Number) })
})

/** The root. Each page is mounted only while it is open, so leaving it discards it. */
export const App = Html.component({
  name: "App",
  model: AppModel,
  message: AppMessage
}).make({
  init: () => ({ page: "issues", openCount: null, helpStart: { query: "", pick: null } }),
  update: {
    ClickedTab: ($, { page }) =>
      page === $.model.page
        ? $.model
        : $.evolve({ page, helpStart: { query: "", pick: null } }),
    ReportedOpenCount: ($, { count }) => $.evolve({ openCount: count }),
    OpenedHelp: ($, { query, id }) => $.evolve({ page: "help", helpStart: { query, pick: id } })
  },
  view: (h, model) => {
    const issuesLabel = model.openCount === null ? "Issues" : `Issues (${model.openCount})`
    const page = model.page === "issues"
      ? IssuesPage(h, {
        key: "issues",
        onEmit: {
          ChangedOpenCount: (e) => AppMessage.ReportedOpenCount({ count: e.count }),
          OpenedHelp: (e) => AppMessage.OpenedHelp({ query: e.query, id: e.id })
        }
      })
      : model.page === "help"
        ? HelpPage(h, { key: "help", props: { query: model.helpStart.query, pick: model.helpStart.pick } })
        : SettingsPage(h, { key: "settings" })
    return h.div.children(
      h.nav.children(
        h.button.attr("data-testid", "tab-issues")
          .attr("aria-pressed", model.page === "issues" ? "true" : "false")
          .on("click", AppMessage.ClickedTab({ page: "issues" }))
          .children(issuesLabel),
        h.button.attr("data-testid", "tab-help")
          .attr("aria-pressed", model.page === "help" ? "true" : "false")
          .on("click", AppMessage.ClickedTab({ page: "help" }))
          .children("Help"),
        h.button.attr("data-testid", "tab-settings")
          .attr("aria-pressed", model.page === "settings" ? "true" : "false")
          .on("click", AppMessage.ClickedTab({ page: "settings" }))
          .children("Settings")
      ),
      page
    )
  }
})
