import { Layer, Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ArchiveCommandsLayers, ArchiveNoDeps } from "./Archive.ts"
import { BoardCommandsLayers, BoardNoDeps } from "./Board.ts"
import { GetArchived, GetChecklist, GetColumn } from "./domain.ts"

const Page = Schema.Literals(["board", "archive"])

const AppMessage = UiSchema.TaggedEnum({ ClickedTab: { page: Page } })

const tabs = [{ page: "board", label: "Board" }, { page: "archive", label: "Archive" }] as const

// Each page is its own component, so leaving a page discards its state, and
// its queries are dropped (they keep nothing once unwatched): opening it again
// starts it afresh.
export const App = Html.component({
  name: "App",
  model: Schema.Struct({ page: Page }),
  message: AppMessage
}).make({
  init: () => ({ page: "board" as const }),
  update: {
    ClickedTab: ($, { page }) => $.evolve({ page })
  },
  view: (h, model) =>
    h.div.class("app").children(
      h.nav.attrs({ role: "tablist", "aria-label": "Pages" }).children(
        tabs.map(({ label, page }) =>
          h.button.key(page)
            .attrs({
              type: "button",
              role: "tab",
              "data-testid": `tab-${page}`,
              "aria-selected": model.page === page ? "true" : "false"
            })
            .on("click", AppMessage.ClickedTab({ page }))
            .children(label)
        )
      ),
      h.main.attr("role", "tabpanel").children(
        model.page === "board" ? BoardNoDeps(h, { key: "board" }) : ArchiveNoDeps(h, { key: "archive" })
      )
    )
}).pipe(
  Component.provide(
    Layer.mergeAll(
      GetColumn.layer,
      GetChecklist.layer,
      GetArchived.layer,
      ...BoardCommandsLayers,
      ...ArchiveCommandsLayers
    )
  )
)
