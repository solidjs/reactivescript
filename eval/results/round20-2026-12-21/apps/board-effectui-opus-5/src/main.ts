import { Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html, HtmlHead } from "effect/ui/html"
import { ArchivePage } from "./archive/components/ArchivePage.ts"
import { BoardPage } from "./board/components/BoardPage.ts"
import { Api } from "./board/services/Api.ts"

const Page = Schema.Literals(["board", "archive"])

const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { page: Page }
})

const css = `
:root { color-scheme: light dark; --bg: #f6f7f9; --panel: #fff; --line: #d9dde3; --text: #1d2330; --muted: #667085; --accent: #2f6fde; --danger: #c4322b; }
@media (prefers-color-scheme: dark) { :root { --bg: #14171c; --panel: #1d2129; --line: #323844; --text: #e6e9ef; --muted: #98a1b2; --accent: #6b9cff; --danger: #ff6b63; } }
body { margin: 0; background: var(--bg); color: var(--text); font: 14px/1.4 system-ui, sans-serif; }
.app { max-width: 1200px; margin: 0 auto; padding: 16px; }
.tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--line); margin-bottom: 16px; }
.tabs button { border: 0; background: none; padding: 8px 14px; font: inherit; color: var(--muted); cursor: pointer; border-bottom: 2px solid transparent; }
.tabs button[aria-selected="true"] { color: var(--text); border-bottom-color: var(--accent); font-weight: 600; }
.board-layout { display: grid; grid-template-columns: 1fr 320px; gap: 16px; align-items: start; }
@media (max-width: 800px) { .board-layout { grid-template-columns: 1fr; } }
.columns { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
@media (max-width: 600px) { .columns { grid-template-columns: 1fr; } }
.column, .detail, .archived { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 12px; }
.column h2, .detail h2, .archive-page h2 { font-size: 15px; margin: 0 0 8px; }
ul { list-style: none; margin: 0; padding: 0; }
.card-row, .item-row { display: flex; align-items: center; gap: 4px; padding: 4px 0; border-bottom: 1px solid var(--line); }
.card { flex: 1; text-align: left; background: none; border: 0; padding: 4px; font: inherit; color: inherit; cursor: pointer; border-radius: 4px; min-width: 0; overflow-wrap: anywhere; }
button.card:hover { background: var(--bg); }
.selected .card { outline: 2px solid var(--accent); }
.pending { color: var(--muted); font-style: italic; }
.moves { display: flex; gap: 2px; }
button { font: inherit; }
.move { width: 26px; height: 26px; padding: 0; border: 1px solid var(--line); border-radius: 4px; background: var(--panel); color: var(--text); cursor: pointer; }
.move:disabled { opacity: .35; cursor: not-allowed; }
form { display: flex; gap: 6px; margin-top: 8px; }
input[type="text"] { flex: 1; min-width: 0; padding: 6px 8px; border: 1px solid var(--line); border-radius: 4px; background: var(--bg); color: var(--text); font: inherit; }
.error { color: var(--danger); margin: 6px 0; }
.muted { color: var(--muted); }
.danger { color: var(--danger); margin-top: 8px; }
.checklist { margin-top: 12px; }
.checklist h3 { font-size: 13px; margin: 0 0 4px; }
.item-row span { flex: 1; }
`

export const App = Html.component({
  name: "App",
  model: Schema.Struct({ page: Page }),
  message: AppMessage
}).make({
  init: () => ({ page: "board" as const }),
  update: {
    ClickedTab: ($, { page }) => page === $.model.page ? $.model : { page }
  },
  head: () => [HtmlHead.lang("en"), HtmlHead.style(css, { key: "app" })],
  view: (h, { page }) =>
    h.div.class("app").children(
      h.nav.attrs({ role: "tablist", "aria-label": "Pages" }).class("tabs").children(
        h.button
          .attrs({ "data-testid": "tab-board", type: "button", role: "tab", "aria-selected": page === "board" ? "true" : "false" })
          .on("click", AppMessage.ClickedTab({ page: "board" }))
          .children("Board"),
        h.button
          .attrs({ "data-testid": "tab-archive", type: "button", role: "tab", "aria-selected": page === "archive" ? "true" : "false" })
          .on("click", AppMessage.ClickedTab({ page: "archive" }))
          .children("Archive")
      ),
      h.main.attr("role", "tabpanel").children(
        // Each page is keyed by itself, so leaving one unmounts it and opening
        // it again starts it fresh.
        page === "board" ? BoardPage(h, { key: "board" }) : ArchivePage(h, { key: "archive" })
      )
    )
}).pipe(Component.provide(Api.layer))
