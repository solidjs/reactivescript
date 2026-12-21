import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HelpPage } from "./HelpPage.ts"
import { IssuesPage } from "./IssuesPage.ts"
import { SettingsPage } from "./SettingsPage.ts"

const Page = Schema.Literals(["issues", "help", "settings"])
const Msg = UiSchema.TaggedEnum({
  ClickedTab: { page: Page },
  ShowedOpen: { n: Schema.Number },
  OpenedHelp: { query: Schema.String, id: Schema.Number }
})

export const App = Html.component({
  name: "App",
  model: Schema.Struct({
    page: Page,
    // the number of open issues the issues page last showed; null until they have loaded once
    openCount: Schema.NullOr(Schema.Number),
    // where the help page opens; every opening is a new visit
    help: Schema.Struct({ query: Schema.String, selected: Schema.NullOr(Schema.Number), visit: Schema.Number })
  }),
  message: Msg
}).make({
  init: () => ({ page: "issues" as const, openCount: null, help: { query: "", selected: null, visit: 0 } }),
  update: {
    ClickedTab: ($, { page }) =>
      page === "help"
        ? $.evolve({ page, help: (h) => ({ query: "", selected: null, visit: h.visit + 1 }) })
        : $.evolve({ page }),
    ShowedOpen: ($, { n }) => $.evolve({ openCount: n }),
    OpenedHelp: ($, { query, id }) => $.evolve({ page: "help" as const, help: (h) => ({ query, selected: id, visit: h.visit + 1 }) })
  },
  view: (h, model) =>
    h.div(
      h.nav(
        h.button.attr("data-testid", "tab-issues").on("click", Msg.ClickedTab({ page: "issues" }))
          .children(model.openCount === null ? "Issues" : `Issues (${model.openCount})`),
        h.button.attr("data-testid", "tab-help").on("click", Msg.ClickedTab({ page: "help" })).children("Help"),
        h.button.attr("data-testid", "tab-settings").on("click", Msg.ClickedTab({ page: "settings" })).children("Settings")
      ),
      model.page === "issues"
        ? IssuesPage(h, {
          key: "issues",
          onEmit: {
            ShowedOpen: ({ n }) => Msg.ShowedOpen({ n }),
            OpenedHelp: ({ query, id }) => Msg.OpenedHelp({ query, id })
          }
        })
        : model.page === "help"
        ? HelpPage(h, { key: `help-${model.help.visit}`, props: { query: model.help.query, selected: model.help.selected } })
        : SettingsPage(h, { key: "settings" })
    )
})
