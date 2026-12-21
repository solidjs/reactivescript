import { Effect, Schema } from "effect"
import { Component, Mount, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Archive } from "./archive/Archive.ts"
import { Board } from "./board/Board.ts"
import { BoardApi } from "./services/BoardApi.ts"
import { styles } from "./styles.ts"

/** Adds the app's stylesheet to the document while the app is mounted. */
const AddStyles = Mount.make("AddStyles", {}, (_node: HTMLElement) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const style = document.createElement("style")
      style.textContent = styles
      document.head.appendChild(style)
      return style
    }),
    (style) => Effect.sync(() => style.remove())
  ).pipe(Effect.as(Component.noop)))

const Page = Schema.Literals(["board", "archive"])

export const AppMessage = UiSchema.TaggedEnum({
  ClickedBoardTab: {},
  ClickedArchiveTab: {}
})

/** The sprint board: two pages behind a row of tabs. Leaving a page unmounts it. */
export const App = Html.component({
  name: "App",
  model: Schema.Struct({ page: Page }),
  message: AppMessage
}).make({
  init: () => ({ page: "board" as const }),
  update: {
    ClickedBoardTab: ($) => $.evolve({ page: "board" }),
    ClickedArchiveTab: ($) => $.evolve({ page: "archive" })
  },
  view: (h, model) =>
    h.div.class("app").onMount(AddStyles()).children(
      h.nav.attrs({ role: "tablist", "aria-label": "Pages" }).class("tabs").children(
        h.button.attrs({
          type: "button",
          role: "tab",
          "data-testid": "tab-board",
          "aria-selected": model.page === "board" ? "true" : "false"
        }).on("click", AppMessage.ClickedBoardTab()).children("Board"),
        h.button.attrs({
          type: "button",
          role: "tab",
          "data-testid": "tab-archive",
          "aria-selected": model.page === "archive" ? "true" : "false"
        }).on("click", AppMessage.ClickedArchiveTab()).children("Archive")
      ),
      h.main.attr("role", "tabpanel").children(
        model.page === "board" ? Board(h, {}) : Archive(h, {})
      )
    )
}).pipe(Component.provide(BoardApi.layer))
