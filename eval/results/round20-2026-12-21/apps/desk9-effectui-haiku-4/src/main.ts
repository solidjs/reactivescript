import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HelpPage } from "./help/HelpPage.ts"
import { IssuesPage } from "./issues/IssuesPage.ts"
import { SettingsPage } from "./settings/SettingsPage.ts"

const Tab = Schema.Literals(["issues", "help", "settings"])
const Hit = Schema.Struct({ id: Schema.Number, name: Schema.String })

const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { tab: Tab },
  ChangedOpenCount: { count: Schema.NullOr(Schema.Number) },
  OpenedRelatedHelp: { query: Schema.String, hit: Hit }
})

/**
 * The desk's root: a row of tabs and the open page. Leaving a page unmounts it,
 * so its state and its loads go; each visit gets a new key so it starts afresh.
 */
export const App = Html.component({
  name: "App",
  model: Schema.Struct({
    tab: Tab,
    visit: Schema.Number,
    openCount: Schema.NullOr(Schema.Number),
    helpQuery: Schema.String,
    helpHit: Schema.NullOr(Hit)
  }),
  message: AppMessage
}).make({
  init: () => ({ tab: "issues", visit: 0, openCount: null, helpQuery: "", helpHit: null }),
  update: {
    ClickedTab: ($, { tab }) =>
      tab === $.model.tab
        ? $.evolve({})
        : $.evolve({ tab, visit: (n) => n + 1, helpQuery: "", helpHit: null }),

    // The count keeps its last value while the open issues are not shown.
    ChangedOpenCount: ($, { count }) =>
      count === null ? $.evolve({}) : $.evolve({ openCount: count }),

    OpenedRelatedHelp: ($, { query, hit }) =>
      $.evolve({ tab: "help", visit: (n) => n + 1, helpQuery: query, helpHit: hit })
  },
  view: (h, model) =>
    h.div.children(
      h.nav.children(
        h.button.attr("data-testid", "tab-issues")
          .on("click", AppMessage.ClickedTab({ tab: "issues" }))
          .children(model.openCount === null ? "Issues" : `Issues (${model.openCount})`),
        h.button.attr("data-testid", "tab-help")
          .on("click", AppMessage.ClickedTab({ tab: "help" }))
          .children("Help"),
        h.button.attr("data-testid", "tab-settings")
          .on("click", AppMessage.ClickedTab({ tab: "settings" }))
          .children("Settings")
      ),
      model.tab === "issues"
        ? IssuesPage(h, {
          key: `issues:${model.visit}`,
          onEmit: {
            CountedOpenIssues: ({ count }) => AppMessage.ChangedOpenCount({ count }),
            OpenedRelatedHelp: ({ query, hit }) => AppMessage.OpenedRelatedHelp({ query, hit })
          }
        })
        : model.tab === "help"
        ? HelpPage(h, {
          key: `help:${model.visit}`,
          props: { query: model.helpQuery, hit: model.helpHit }
        })
        : SettingsPage(h, { key: `settings:${model.visit}` })
    )
})
