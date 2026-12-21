import { Layer, Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Archive, ArchiveLayers } from "./archive"
import { Board, BoardLayers } from "./board"

const Page = Schema.Literals(["board", "archive"])

const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { page: Page }
})

const AppNoDeps = Html.component({
  name: "App",
  model: Schema.Struct({ page: Page }),
  message: AppMessage
}).make({
  init: () => ({ page: "board" as const }),
  update: {
    ClickedTab: (_, { page }) => ({ page })
  },
  // Only the open page is in the tree, so leaving a page discards it.
  view: (h, model) =>
    h.div.children(
      h.nav.children(
        h.button.attr("data-testid", "tab-board")
          .on("click", AppMessage.ClickedTab({ page: "board" }))
          .children("Board"),
        h.button.attr("data-testid", "tab-archive")
          .on("click", AppMessage.ClickedTab({ page: "archive" }))
          .children("Archive")
      ),
      model.page === "board" ? Board(h, {}) : Archive(h, {})
    )
})

export const App = AppNoDeps.pipe(
  Component.provide(Layer.mergeAll(BoardLayers, ArchiveLayers))
)
