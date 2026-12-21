import { Layer, Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Help } from "./help/Help.ts"
import { Issues } from "./issues/Issues.ts"
import { HelpPage } from "./pages/HelpPage.ts"
import { IssuesPage } from "./pages/IssuesPage.ts"
import { SettingsPage } from "./pages/SettingsPage.ts"
import { UserSettings } from "./settings/UserSettings.ts"

const Page = Schema.Literals(["issues", "help", "settings"])
type Page = typeof Page.Type

const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { page: Page },
  ChangedOpenCount: { count: Schema.Number },
  OpenedRelatedHelp: { query: Schema.String, hitId: Schema.Number }
})

const HelpOpening = Schema.Struct({ query: Schema.String, hitId: Schema.Number })

const AppModel = Schema.Struct({
  page: Page,
  // Bumped each time a page opens, so it mounts fresh: leaving a page discards it.
  visit: Schema.Number,
  // The last count the list of open issues showed; null until it first loads.
  openCount: Schema.NullOr(Schema.Number),
  // How the help page opens: empty, or from an issue's related help.
  helpOpening: Schema.NullOr(HelpOpening)
})

const tabs: ReadonlyArray<{ readonly page: Page; readonly label: string }> = [
  { page: "issues", label: "Issues" },
  { page: "help", label: "Help" },
  { page: "settings", label: "Settings" }
]

export const App = Html.component({
  name: "App",
  model: AppModel,
  message: AppMessage
}).make({
  init: () => ({ page: "issues" as const, visit: 0, openCount: null, helpOpening: null }),
  update: {
    ClickedTab: ($, { page }) =>
      page === $.model.page ? $.model : $.evolve({ page, visit: (n) => n + 1, helpOpening: null }),
    ChangedOpenCount: ($, { count }) => $.evolve({ openCount: count }),
    OpenedRelatedHelp: ($, { hitId, query }) =>
      $.evolve({ page: "help", visit: (n) => n + 1, helpOpening: { query, hitId } })
  },
  view: (h, model) =>
    h.div(
      h.nav.attr("aria-label", "Pages").children(
        tabs.map(({ label, page }) =>
          h.button
            .key(page)
            .attrs({
              type: "button",
              "data-testid": `tab-${page}`,
              "aria-current": model.page === page ? "page" : undefined
            })
            .on("click", AppMessage.ClickedTab({ page }))
            .children(page === "issues" && model.openCount !== null ? `${label} (${model.openCount})` : label)
        )
      ),
      h.main(
        model.page === "issues"
          ? IssuesPage(h, {
            key: `issues-${model.visit}`,
            onEmit: {
              ChangedOpenCount: ({ count }) => AppMessage.ChangedOpenCount({ count }),
              OpenedRelatedHelp: ({ hitId, query }) => AppMessage.OpenedRelatedHelp({ query, hitId })
            }
          })
          : model.page === "help"
          ? HelpPage(h, { key: `help-${model.visit}`, props: { opened: model.helpOpening } })
          : SettingsPage(h, { key: `settings-${model.visit}` })
      )
    )
}).pipe(
  // The backend's services, shared by every page.
  Component.provide(Layer.mergeAll(Issues.layer, Help.layer, UserSettings.layer))
)
