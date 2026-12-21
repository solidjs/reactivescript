import { Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ArchivePage } from "./ArchivePage.ts"
import { BoardApi } from "./BoardApi.ts"
import { BoardPage } from "./BoardPage.ts"

const Tab = Schema.Literals(["board", "archive"])

const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { tab: Tab }
})

/**
 * The sprint board: a row of tabs over the board page and the archive page.
 * Only the open page is mounted, so leaving a page discards it and opening it
 * again starts it afresh.
 */
export const App = Html.component({
  name: "App",
  model: Schema.Struct({
    tab: Tab,
    // part of each page's key: every opening of a page is a new instance
    visit: Schema.Number
  }),
  message: AppMessage
}).make({
  init: () => ({ tab: "board" as const, visit: 0 }),
  update: {
    ClickedTab: ($, { tab }) => (tab === $.model.tab ? $.model : $.evolve({ tab, visit: (n) => n + 1 }))
  },
  view: (h, model) =>
    h.div.class("app").children(
      h.nav.class("tabs").attr("role", "tablist").children(
        h.button.attr("type", "button").attr("role", "tab").attr("data-testid", "tab-board")
          .attr("aria-selected", model.tab === "board" ? "true" : "false")
          .on("click", AppMessage.ClickedTab({ tab: "board" }))
          .children("Board"),
        h.button.attr("type", "button").attr("role", "tab").attr("data-testid", "tab-archive")
          .attr("aria-selected", model.tab === "archive" ? "true" : "false")
          .on("click", AppMessage.ClickedTab({ tab: "archive" }))
          .children("Archive")
      ),
      h.main.children(
        model.tab === "board"
          ? BoardPage(h, { key: `board-${model.visit}`, props: {} })
          : ArchivePage(h, { key: `archive-${model.visit}`, props: {} })
      )
    )
}).pipe(Component.provide(BoardApi.layer))
