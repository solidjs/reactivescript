import { Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Api } from "./Api.ts"
import { HelpPage, HelpSeed } from "./help/HelpPage.ts"
import { IssuesPage } from "./issues/IssuesPage.ts"
import { SettingsPage } from "./settings/SettingsPage.ts"

const Page = Schema.Literals(["issues", "help", "settings"])
type Page = typeof Page.Type

const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { page: Page },
  CountedOpenIssues: { count: Schema.Number },
  OpenedRelatedHit: { q: Schema.String, hitId: Schema.Number }
})

const tabs: ReadonlyArray<{ readonly page: Page; readonly label: string }> = [
  { page: "issues", label: "Issues" },
  { page: "help", label: "Help" },
  { page: "settings", label: "Settings" }
]

/**
 * The issue desk: three pages behind a row of tabs. Only the open page is
 * mounted, so leaving a page discards it; `visit` is part of each page's key,
 * so opening a page always starts it afresh.
 */
export const App = Html.component({
  name: "App",
  model: Schema.Struct({
    page: Page,
    visit: Schema.Number,
    /** Rows in the list of open issues, as last shown; null until they first load. */
    openCount: Schema.NullOr(Schema.Number),
    /** Where the help page starts when a related hit opened it. */
    helpSeed: Schema.NullOr(HelpSeed)
  }),
  message: AppMessage
}).make({
  init: () => ({ page: "issues" as const, visit: 0, openCount: null, helpSeed: null }),
  update: {
    ClickedTab: ($, { page }) => $.evolve({ page, visit: (n) => n + 1, helpSeed: null }),
    CountedOpenIssues: ($, { count }) => $.evolve({ openCount: count }),
    OpenedRelatedHit: ($, { q, hitId }) =>
      $.evolve({ page: "help", visit: (n) => n + 1, helpSeed: { q, hitId } })
  },
  view: (h, model) =>
    h.div.class("desk").children(
      h.nav.attr("role", "tablist").attr("aria-label", "Pages").children(
        tabs.map(({ label, page }) =>
          h.button.key(page).attr("data-testid", `tab-${page}`).attr("type", "button").attr("role", "tab")
            .attr("aria-selected", model.page === page ? "true" : "false")
            .on("click", AppMessage.ClickedTab({ page }))
            .children(page === "issues" && model.openCount !== null ? `${label} (${model.openCount})` : label)
        )
      ),
      h.main.attr("role", "tabpanel").children(
        model.page === "issues"
          ? IssuesPage(h, {
            key: `issues:${model.visit}`,
            onEmit: {
              CountedOpenIssues: ({ count }) => AppMessage.CountedOpenIssues({ count }),
              OpenedRelatedHit: ({ hitId, q }) => AppMessage.OpenedRelatedHit({ q, hitId })
            }
          })
          : model.page === "help"
          ? HelpPage(h, { key: `help:${model.visit}`, props: { seed: model.helpSeed } })
          : SettingsPage(h, { key: `settings:${model.visit}` })
      )
    )
}).pipe(
  // The pages provide their own Commands; the backend client is shared by all of them.
  Component.provide(Api.layer)
)
