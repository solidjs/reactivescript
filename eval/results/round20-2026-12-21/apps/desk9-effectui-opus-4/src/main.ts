import { Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Api, testId } from "./domain.ts"
import { HelpPage } from "./HelpPage.ts"
import { IssuesPage } from "./IssuesPage.ts"
import { SettingsPage } from "./SettingsPage.ts"

const Page = Schema.Literals(["issues", "help", "settings"])
type Page = typeof Page.Type

const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { page: Page },
  CountedOpenIssues: { count: Schema.Number },
  RequestedHelp: { query: Schema.String, id: Schema.Number }
})

const AppModel = Schema.Struct({
  page: Page,
  // Bumped whenever a page is opened, so the page starts over.
  visit: Schema.Number,
  openCount: Schema.NullOr(Schema.Number),
  // What the help page opens on, when the related-help link opened it.
  helpSeed: Schema.NullOr(Schema.Struct({ query: Schema.String, id: Schema.Number }))
})

const tabs: ReadonlyArray<{ readonly page: Page; readonly label: string }> = [
  { page: "issues", label: "Issues" },
  { page: "help", label: "Help" },
  { page: "settings", label: "Settings" }
]

export const App = Html.component({
  name: "App",
  model: AppModel,
  message: AppMessage,
  restore: false
}).make({
  init: () => ({ page: "issues" as const, visit: 0, openCount: null, helpSeed: null }),
  update: {
    ClickedTab: ($, { page }) =>
      page === $.model.page && $.model.helpSeed === null
        ? $.model
        : $.evolve({ page, visit: (n) => n + 1, helpSeed: null }),
    CountedOpenIssues: ($, { count }) => $.evolve({ openCount: count }),
    RequestedHelp: ($, { id, query }) => $.evolve({ page: "help", visit: (n) => n + 1, helpSeed: { query, id } })
  },
  view: (h, model) =>
    h.div.class("desk").children(
      h.nav.attrs({ role: "tablist", "aria-label": "Pages" }).children(
        tabs.map(({ label, page }) =>
          h.button.key(page).attrs({
            type: "button",
            role: "tab",
            [testId]: `tab-${page}`,
            "aria-selected": `${model.page === page}`
          })
            .on("click", AppMessage.ClickedTab({ page }))
            .children(page === "issues" && model.openCount !== null ? `${label} (${model.openCount})` : label)
        )
      ),
      h.main.attr("role", "tabpanel").children(
        model.page === "issues"
          ? IssuesPage(h, {
            key: `issues-${model.visit}`,
            onEmit: {
              CountedOpenIssues: ({ count }) => AppMessage.CountedOpenIssues({ count }),
              RequestedHelp: ({ id, query }) => AppMessage.RequestedHelp({ id, query })
            }
          })
          : model.page === "help"
          ? HelpPage(h, {
            key: `help-${model.visit}`,
            props: { initialQuery: model.helpSeed?.query ?? "", initialHitId: model.helpSeed?.id ?? null }
          })
          : SettingsPage(h, { key: `settings-${model.visit}` })
      )
    )
}).pipe(Component.provide(Api.layer))
