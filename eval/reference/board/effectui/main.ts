import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ArchivePage } from "./ArchivePage.ts"
import { BoardPage } from "./BoardPage.ts"

const Page = Schema.Literals(["board", "archive"])
const AppMessage = UiSchema.TaggedEnum({ ClickedTab: { page: Page } })

export const App = Html.component({
  name: "App",
  model: Schema.Struct({ page: Page }),
  message: AppMessage
}).make({
  init: () => ({ page: "board" as const }),
  update: { ClickedTab: ($, { page }) => $.evolve({ page }) },
  view: (h, model) =>
    h.div(
      h.nav(
        h.button.attr("data-testid", "tab-board").attr("aria-pressed", model.page === "board" ? "true" : "false")
          .on("click", AppMessage.ClickedTab({ page: "board" })).children("Board"),
        h.button.attr("data-testid", "tab-archive").attr("aria-pressed", model.page === "archive" ? "true" : "false")
          .on("click", AppMessage.ClickedTab({ page: "archive" })).children("Archive")
      ),
      // a page's key changes with the page, so opening it again starts it fresh
      model.page === "board" ? BoardPage(h, { key: "board" }) : ArchivePage(h, { key: "archive" })
    )
})
