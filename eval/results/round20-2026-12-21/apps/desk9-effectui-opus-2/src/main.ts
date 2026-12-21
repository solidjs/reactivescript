import { Layer, Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HelpLayer, HelpPage } from "./HelpPage.ts"
import { IssuesLayer, IssuesPage } from "./IssuesPage.ts"
import { SettingsLayer, SettingsPage } from "./SettingsPage.ts"

const Page = UiSchema.TaggedEnum({
  Issues: {},
  Help: { query: Schema.String, pick: Schema.NullOr(Schema.Number) },
  Settings: {}
})

const AppModel = Schema.Struct({
  page: Page,
  /** Part of the page's key: bumping it starts the page afresh. */
  visit: Schema.Number,
  /** The open-issue count last shown, or null until the open issues first load. */
  openCount: Schema.NullOr(Schema.Number)
})

const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { page: Schema.Literals(["issues", "help", "settings"]) },
  ChangedOpenCount: { count: Schema.Number },
  OpenedRelatedHit: { query: Schema.String, id: Schema.Number }
})

export const App = Html.component({
  name: "App",
  model: AppModel,
  message: AppMessage
}).make({
  init: () => ({ page: Page.Issues(), visit: 0, openCount: null }),
  update: {
    ClickedTab: ($, { page }) => {
      const current = $.model.page
      const same = (page === "issues" && current._tag === "Issues") ||
        (page === "settings" && current._tag === "Settings") ||
        (page === "help" && current._tag === "Help" && current.query === "" && current.pick === null)
      if (same) return $.model
      const next = page === "issues"
        ? Page.Issues()
        : page === "help"
        ? Page.Help({ query: "", pick: null })
        : Page.Settings()
      return $.evolve({ page: next, visit: (v) => v + 1 })
    },
    ChangedOpenCount: ($, { count }) => $.evolve({ openCount: count }),
    OpenedRelatedHit: ($, { id, query }) =>
      $.evolve({ page: Page.Help({ query, pick: id }), visit: (v) => v + 1 })
  },
  view: (h, model) => {
    const tab = (page: "issues" | "help" | "settings", label: string, active: boolean) =>
      h.button.attrs({
        type: "button",
        role: "tab",
        "data-testid": `tab-${page}`,
        "aria-selected": active ? "true" : "false"
      }).on("click", AppMessage.ClickedTab({ page })).children(label)
    const page = model.page
    const key = `${page._tag}-${model.visit}`
    return h.div(
      h.nav.attr("role", "tablist").attr("aria-label", "Pages").children(
        tab("issues", model.openCount === null ? "Issues" : `Issues (${model.openCount})`, page._tag === "Issues"),
        " ",
        tab("help", "Help", page._tag === "Help"),
        " ",
        tab("settings", "Settings", page._tag === "Settings")
      ),
      h.main.attr("role", "tabpanel").children(
        page._tag === "Issues"
          ? IssuesPage(h, {
            key,
            props: {},
            onEmit: {
              ChangedOpenCount: ({ count }) => AppMessage.ChangedOpenCount({ count }),
              OpenedRelatedHit: ({ id, query }) => AppMessage.OpenedRelatedHit({ query, id })
            }
          })
          : page._tag === "Help"
          ? HelpPage(h, { key, props: { query: page.query, pick: page.pick } })
          : SettingsPage(h, { key, props: {} })
      )
    )
  }
}).pipe(Component.provide(Layer.mergeAll(IssuesLayer, HelpLayer, SettingsLayer)))
