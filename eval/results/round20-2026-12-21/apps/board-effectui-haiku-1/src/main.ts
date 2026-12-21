import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { BoardPage } from "./board/BoardPage.ts"
import { ArchivePage } from "./archive/ArchivePage.ts"

const Tab = Schema.Literals(["board", "archive"])

const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { tab: Tab }
})

// The root has no props. Each page is placed only while its tab is open, so
// leaving a page discards its state and opening it again starts it afresh.
export const App = Html.component({
  name: "App",
  model: Schema.Struct({ tab: Tab }),
  message: AppMessage
}).make({
  init: () => ({ tab: "board" as const }),
  update: {
    ClickedTab: ($, { tab }) => $.set({ tab })
  },
  view: (h, model) =>
    h.div.children(
      h.nav.attrs({ style: "display:flex;gap:0.5rem;margin-bottom:1rem" }).children(
        h.button.attrs({ "data-testid": "tab-board", type: "button" })
          .on("click", AppMessage.ClickedTab({ tab: "board" }))
          .children("Board"),
        h.button.attrs({ "data-testid": "tab-archive", type: "button" })
          .on("click", AppMessage.ClickedTab({ tab: "archive" }))
          .children("Archive")
      ),
      model.tab === "board" ? BoardPage(h, {}) : ArchivePage(h, {})
    )
})
