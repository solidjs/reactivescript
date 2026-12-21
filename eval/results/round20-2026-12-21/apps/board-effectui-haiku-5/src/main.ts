import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Archive } from "./archive.ts"
import { Board } from "./board.ts"

const Tab = Schema.Literals(["board", "archive"])

const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { tab: Tab }
})

// The root: a tab bar and the open page. Leaving a page unmounts it, so
// opening it again starts it afresh.
export const App = Html.component({
  name: "App",
  model: Schema.Struct({ tab: Tab }),
  message: AppMessage
}).make({
  init: () => ({ tab: "board" as const }),
  update: {
    ClickedTab: ($, { tab }) => $.evolve({ tab })
  },
  view: (h, model) =>
    h.div.children(
      h.nav.children(
        h.button.attr("data-testid", "tab-board")
          .attr("aria-pressed", model.tab === "board" ? "true" : "false")
          .on("click", AppMessage.ClickedTab({ tab: "board" }))
          .children("Board"),
        h.button.attr("data-testid", "tab-archive")
          .attr("aria-pressed", model.tab === "archive" ? "true" : "false")
          .on("click", AppMessage.ClickedTab({ tab: "archive" }))
          .children("Archive")
      ),
      model.tab === "board" ? Board(h, {}) : Archive(h, {})
    )
})
