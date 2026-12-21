import { Layer, Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Archive, archiveLayers } from "./archive.js"
import { Board, boardLayers } from "./board.js"

const Page = Schema.Literals(["board", "archive"])

const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { page: Page }
})

/** The sprint board: two pages behind a row of tabs. Leaving a page discards it. */
export const App = Html.component({
  name: "App",
  model: Schema.Struct({ page: Page }),
  message: AppMessage
}).make({
  init: () => ({ page: "board" }),
  update: {
    ClickedTab: ($, { page }) => $.evolve({ page })
  },
  view: (h, model) =>
    h.div.children(
      h.header.children(
        h.h1("Sprint board"),
        h.nav.attr("aria-label", "Pages").children(
          h.button.attrs({ type: "button", "data-testid": "tab-board", "aria-current": model.page === "board" ? "page" : "false" })
            .on("click", AppMessage.ClickedTab({ page: "board" }))
            .children("Board"),
          h.button.attrs({ type: "button", "data-testid": "tab-archive", "aria-current": model.page === "archive" ? "page" : "false" })
            .on("click", AppMessage.ClickedTab({ page: "archive" }))
            .children("Archive")
        )
      ),
      model.page === "board" ? Board(h, {}) : Archive(h, {})
    )
}).pipe(Component.provide(Layer.mergeAll(boardLayers, archiveLayers)))
