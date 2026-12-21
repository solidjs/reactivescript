import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ArchivePage } from "./ArchivePage.ts"
import { BoardPage } from "./BoardPage.ts"

const Tab = Schema.Literals(["board", "archive"])
const AppMessage = UiSchema.TaggedEnum({ ClickedTab: { tab: Tab } })

// The root has no props. Each page is keyed apart, so leaving a page
// unmounts it and its state and running Commands go with it.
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
        h.button.attr("data-testid", "tab-board").on("click", AppMessage.ClickedTab({ tab: "board" })).children("Board"),
        h.button.attr("data-testid", "tab-archive").on("click", AppMessage.ClickedTab({ tab: "archive" })).children("Archive")
      ),
      model.tab === "board"
        ? BoardPage(h, { key: "board" })
        : ArchivePage(h, { key: "archive" })
    )
})
