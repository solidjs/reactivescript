import { Layer, Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { BrowserHost, Html } from "effect/ui/html"
import { Api, Hit } from "./Api.ts"
import { HelpPage } from "./help/HelpPage.ts"
import { IssuesPage } from "./issues/IssuesPage.ts"
import { SettingsPage } from "./settings/SettingsPage.ts"

const Tab = Schema.Literals(["issues", "help", "settings"])
type Tab = typeof Tab.Type

export const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { tab: Tab },
  CountedOpenIssues: { count: Schema.Number },
  RequestedHelp: { query: Schema.String, hits: Schema.Array(Hit), id: Schema.Number }
})

// Where the help page starts when it next opens.
const HelpStart = Schema.Struct({
  query: Schema.String,
  hits: Schema.NullOr(Schema.Array(Hit)),
  selected: Schema.NullOr(Schema.Number)
})

const emptyHelp = { query: "", hits: null, selected: null }
const isStarted = (start: typeof HelpStart.Type) => start.query !== "" || start.selected !== null

export const AppModel = Schema.Struct({
  tab: Tab,
  // Bumped whenever a page opens, so the page always mounts afresh.
  visit: Schema.Number,
  openCount: Schema.NullOr(Schema.Number),
  helpStart: HelpStart
})

const testId = "data-testid"

export const App = Html.component({
  name: "App",
  model: AppModel,
  message: AppMessage
}).make({
  init: () => ({ tab: "issues" as const, visit: 0, openCount: null, helpStart: emptyHelp }),
  update: {
    ClickedTab: ($, { tab }) =>
      tab === $.model.tab && !(tab === "help" && isStarted($.model.helpStart))
        ? $.model
        : $.evolve({ tab, visit: (n) => n + 1, helpStart: emptyHelp }),
    CountedOpenIssues: ($, { count }) => $.evolve({ openCount: count }),
    RequestedHelp: ($, { hits, id, query }) =>
      $.evolve({ tab: "help", visit: (n) => n + 1, helpStart: { query, hits, selected: id } })
  },
  view: (h, model) => {
    const tabButton = (tab: Tab, label: string) =>
      h.button.attr(testId, `tab-${tab}`).attr("type", "button").attr("role", "tab")
        .attr("aria-selected", model.tab === tab ? "true" : "false")
        .on("click", AppMessage.ClickedTab({ tab }))
        .children(label)
    const key = `${model.tab}-${model.visit}`
    return h.div.class("desk").children(
      h.nav.attr("role", "tablist").attr("aria-label", "Pages").children(
        tabButton("issues", model.openCount === null ? "Issues" : `Issues (${model.openCount})`),
        tabButton("help", "Help"),
        tabButton("settings", "Settings")
      ),
      h.main.attr("role", "tabpanel").children(
        model.tab === "issues"
          ? IssuesPage(h, {
            key,
            onEmit: {
              CountedOpenIssues: ({ count }) => AppMessage.CountedOpenIssues({ count }),
              RequestedHelp: ({ hits, id, query }) => AppMessage.RequestedHelp({ query, hits, id })
            }
          })
          : model.tab === "help"
          ? HelpPage(h, {
            key,
            props: {
              initialQuery: model.helpStart.query,
              initialHits: model.helpStart.hits,
              initialSelected: model.helpStart.selected
            }
          })
          : SettingsPage(h, { key })
      )
    )
  }
}).pipe(Component.provide(Api.layer))

// Mounted by the harness; also runnable on its own.
export const Main = Layer.suspend(() => BrowserHost.mount(App, {}, document.getElementById("app")!))
