import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Archive } from "./Archive.ts"
import { Board } from "./Board.ts"

const Page = Schema.Literals(["board", "archive"])

export const AppMessage = UiSchema.TaggedEnum({
  ClickedBoardTab: {},
  ClickedArchiveTab: {}
})

// The root holds which page is open. Each visit to a page mounts it under a
// new key, so leaving a page discards it and opening it again starts over.
export const App = Html.component({
  name: "App",
  model: Schema.Struct({ page: Page, visit: Schema.Number }),
  message: AppMessage
}).make({
  init: () => ({ page: "board" as const, visit: 0 }),
  update: {
    ClickedBoardTab: ($) => $.model.page === "board" ? $.model : $.evolve({ page: "board", visit: (n) => n + 1 }),
    ClickedArchiveTab: ($) =>
      $.model.page === "archive" ? $.model : $.evolve({ page: "archive", visit: (n) => n + 1 })
  },
  view: (h, model) =>
    h.div.class("app").attr("style", "font: 14px/1.4 system-ui, sans-serif; padding: 12px").children(
      h.nav.class("tabs").attr("style", "display: flex; gap: 4px; margin-bottom: 12px").attr("role", "tablist").children(
        h.button.attr("data-testid", "tab-board").attr("type", "button").attr("role", "tab")
          .attr("aria-selected", model.page === "board" ? "true" : "false")
          .on("click", AppMessage.ClickedBoardTab()).children("Board"),
        h.button.attr("data-testid", "tab-archive").attr("type", "button").attr("role", "tab")
          .attr("aria-selected", model.page === "archive" ? "true" : "false")
          .on("click", AppMessage.ClickedArchiveTab()).children("Archive")
      ),
      h.main.children(
        model.page === "board"
          ? Board(h, { key: `board-${model.visit}` })
          : Archive(h, { key: `archive-${model.visit}` })
      )
    )
})
