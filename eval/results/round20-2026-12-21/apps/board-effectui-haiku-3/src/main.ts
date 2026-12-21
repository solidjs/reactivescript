import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Archive } from "./Archive.ts"
import { Board } from "./Board.ts"

const Page = Schema.Literals(["board", "archive"])

const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { page: Page }
})

// The root shows one page at a time. Leaving a page unmounts it, which
// discards its Model and interrupts its Commands; opening it again starts it
// afresh.
export const App = Html.component({
  name: "App",
  model: Schema.Struct({ page: Page }),
  message: AppMessage
}).make({
  init: () => ({ page: "board" as const }),
  update: {
    ClickedTab: ($, { page }) => $.set({ page })
  },
  view: (h, model) =>
    h.div.class("app").children(
      h.nav.children(
        h.button.attr("data-testid", "tab-board")
          .attr("aria-current", model.page === "board" ? "page" : "false")
          .on("click", AppMessage.ClickedTab({ page: "board" }))
          .children("Board"),
        h.button.attr("data-testid", "tab-archive")
          .attr("aria-current", model.page === "archive" ? "page" : "false")
          .on("click", AppMessage.ClickedTab({ page: "archive" }))
          .children("Archive")
      ),
      model.page === "board" ? Board(h, {}) : Archive(h, {})
    )
})
