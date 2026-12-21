import { Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html, HtmlHead } from "effect/ui/html"
import { Board } from "./board/Board.ts"
import { ArchivePage } from "./pages/ArchivePage.ts"
import { BoardPage } from "./pages/BoardPage.ts"

const Tab = Schema.Literals(["board", "archive"])

export const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { tab: Tab }
})

const styles = `
.app { font: 14px/1.4 system-ui, sans-serif; color: #1d1d1f; max-width: 1200px; margin: 0 auto; padding: 12px; }
.tabs { display: flex; gap: 4px; margin-bottom: 12px; border-bottom: 1px solid #ccc; }
.tabs button { border: 0; background: none; padding: 8px 14px; cursor: pointer; font: inherit; border-bottom: 2px solid transparent; }
.tabs button[aria-selected="true"] { border-bottom-color: #2563eb; font-weight: 600; }
.board-page { display: grid; grid-template-columns: 1fr 300px; gap: 12px; }
.board-page > [role="alert"] { grid-column: 1 / -1; margin: 0; }
.columns { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.column, .detail { background: #f4f5f7; border-radius: 8px; padding: 8px; }
.column h2 { font-size: 15px; margin: 4px 0 8px; }
.cards { list-style: none; padding: 0; margin: 0; display: grid; gap: 6px; }
.card { background: #fff; border-radius: 6px; padding: 6px; box-shadow: 0 1px 2px rgba(0,0,0,.15); display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.card.selected { outline: 2px solid #2563eb; }
.card.pending { opacity: .6; }
.card-title { flex: 1 1 100%; text-align: left; border: 0; background: none; font: inherit; cursor: pointer; padding: 2px; }
.moves button { min-width: 28px; }
.add-card { margin-top: 8px; display: flex; gap: 4px; }
.add-card input { flex: 1; min-width: 0; }
[role="alert"] { color: #b42318; }
.checklist ul, .archive-page ul { padding-left: 0; list-style: none; }
.checklist li, .archive-page li { display: flex; gap: 8px; align-items: center; margin: 2px 0; }
@media (max-width: 800px) { .board-page, .columns { grid-template-columns: 1fr; } }
`

export const App = Html.component({
  name: "App",
  model: Schema.Struct({ tab: Tab }),
  message: AppMessage
}).make({
  init: () => ({ tab: "board" as const }),
  update: {
    ClickedTab: ($, { tab }) => $.evolve({ tab })
  },
  head: () => [HtmlHead.style(styles, { key: "board-app" })],
  view: (h, model) =>
    h.div.class("app").children(
      h.nav.attrs({ role: "tablist", "aria-label": "Pages" }).class("tabs").children(
        h.button.attrs({ type: "button", role: "tab", "data-testid": "tab-board", "aria-selected": model.tab === "board" ? "true" : "false" })
          .on("click", AppMessage.ClickedTab({ tab: "board" }))
          .children("Board"),
        h.button.attrs({ type: "button", role: "tab", "data-testid": "tab-archive", "aria-selected": model.tab === "archive" ? "true" : "false" })
          .on("click", AppMessage.ClickedTab({ tab: "archive" }))
          .children("Archive")
      ),
      h.main.attr("role", "tabpanel").children(
        model.tab === "board"
          ? BoardPage(h, { key: "board" })
          : ArchivePage(h, { key: "archive" })
      )
    )
}).pipe(Component.provide(Board.layer))
