import { Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Backend } from "./backend.js"
import { HelpPage } from "./help/HelpPage.js"
import { IssuesPage } from "./issues/IssuesPage.js"
import { SettingsPage } from "./settings/SettingsPage.js"

const Page = Schema.Literals(["issues", "help", "settings"])
const Hit = Schema.Struct({ id: Schema.Number, name: Schema.String })
const HelpSeed = Schema.Struct({ query: Schema.String, hit: Hit })

const AppModel = Schema.Struct({
  page: Page,
  helpSeed: Schema.NullOr(HelpSeed),
  openCount: Schema.NullOr(Schema.Number)
})

const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { page: Page },
  ReceivedOpenCount: { count: Schema.Number },
  ReceivedHelpRequest: { query: Schema.String, hit: Hit }
})

// The app shell: three tabs and the one page on screen. A page that is not on
// screen is unmounted, so leaving it discards its state.
export const App = Html.component({
  name: "App",
  model: AppModel,
  message: AppMessage
}).make({
  init: () => ({ page: "issues", helpSeed: null, openCount: null }),
  update: {
    ClickedTab: ($, { page }) =>
      page === $.model.page ? $.model : $.evolve({ page, helpSeed: null }),
    ReceivedOpenCount: ($, { count }) => $.evolve({ openCount: count }),
    ReceivedHelpRequest: ($, { query, hit }) => $.evolve({ page: "help", helpSeed: { query, hit } })
  },
  view: (h, m) => {
    const issuesLabel = m.openCount === null ? "Issues" : `Issues (${m.openCount})`
    const tab = (page: "issues" | "help" | "settings", label: string) =>
      h.button.attr("type", "button").attr("data-testid", `tab-${page}`)
        .attr("aria-pressed", (m.page === page) ? "true" : "false")
        .on("click", AppMessage.ClickedTab({ page }))
        .children(label)
    return h.div.children(
      h.nav.attr("aria-label", "Pages").children(
        tab("issues", issuesLabel),
        tab("help", "Help"),
        tab("settings", "Settings")
      ),
      m.page === "issues" && IssuesPage(h, {
        onEmit: {
          OpenCounted: ({ count }) => AppMessage.ReceivedOpenCount({ count }),
          OpenedHelp: ({ query, hit }) => AppMessage.ReceivedHelpRequest({ query, hit })
        }
      }),
      m.page === "help" && HelpPage(h, { props: { seed: m.helpSeed } }),
      m.page === "settings" && SettingsPage(h, {})
    )
  }
}).pipe(Component.provide(Backend.layer))
