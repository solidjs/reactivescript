import { Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ArchivePage } from "./archive.ts"
import { BoardApi } from "./backend.ts"
import { Board } from "./board.ts"

const Tab = Schema.Literals(["board", "archive"])
type Tab = typeof Tab.Type

const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { tab: Tab }
})

const STYLE = `
:root { color-scheme: light dark; --fg: #1d1d1f; --bg: #f6f6f7; --panel: #fff; --line: #d8d8dc; --muted: #6b6b70; --accent: #2f6fde; --error: #b3261e; }
@media (prefers-color-scheme: dark) { :root { --fg: #ececef; --bg: #151517; --panel: #1f1f23; --line: #37373d; --muted: #9a9aa2; --accent: #7aa7ff; --error: #ff8a80; } }
body { margin: 0; font: 14px/1.4 system-ui, sans-serif; color: var(--fg); background: var(--bg); }
.app { max-width: 1200px; margin: 0 auto; padding: 16px; }
.tabs { display: flex; gap: 8px; margin-bottom: 16px; }
.tabs button[aria-pressed="true"] { background: var(--accent); color: #fff; border-color: var(--accent); }
button { font: inherit; padding: 4px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--panel); color: inherit; cursor: pointer; }
button:disabled { opacity: .45; cursor: not-allowed; }
input { font: inherit; padding: 4px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--panel); color: inherit; min-width: 0; }
.board { display: grid; grid-template-columns: 1fr minmax(260px, 340px); gap: 16px; align-items: start; }
.columns { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
@media (max-width: 800px) { .board, .columns { grid-template-columns: 1fr; } }
.column, .detail, .archive-page { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 12px; }
.column h2, .detail h2, .archive-page h2 { font-size: 16px; margin: 0 0 8px; }
ul.cards, ul.items { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.card { flex: 1 1 auto; padding: 6px 8px; border: 1px solid var(--line); border-radius: 6px; cursor: pointer; overflow-wrap: anywhere; }
.row.selected .card { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.row.adding .card { opacity: .6; cursor: default; }
.moves { display: flex; gap: 2px; }
.moves button { padding: 2px 6px; }
.add-card, .inline { display: flex; gap: 6px; margin-top: 10px; }
.add-card input, .inline input { flex: 1; }
.muted { color: var(--muted); }
.error { color: var(--error); }
.errors:empty { display: none; }
`

const installStyle = () => {
  if (typeof document === "undefined" || document.getElementById("board-style") !== null) return
  const style = document.createElement("style")
  style.id = "board-style"
  style.textContent = STYLE
  document.head.appendChild(style)
}
installStyle()

export const App = Html.component({
  name: "App",
  model: Schema.Struct({ tab: Tab }),
  message: AppMessage
}).make({
  init: () => ({ tab: "board" as const }),
  update: {
    ClickedTab: ($, { tab }) => $.evolve({ tab })
  },
  view: (h, model) => {
    const tabButton = (tab: Tab, label: string) =>
      h.button
        .key(tab)
        .attrs({ type: "button", "data-testid": `tab-${tab}`, "aria-pressed": `${model.tab === tab}` })
        .on("click", AppMessage.ClickedTab({ tab }))
        .children(label)
    return h.div.class("app").children(
      h.nav.class("tabs").attr("aria-label", "Pages").children(
        tabButton("board", "Board"),
        tabButton("archive", "Archive")
      ),
      // Each page mounts fresh when opened and is discarded when left.
      h.main.children(model.tab === "board" ? Board(h, {}) : ArchivePage(h, {}))
    )
  }
}).pipe(Component.provide(BoardApi.layer))
