import { ArchivePage } from "./archive.js";
import { BoardPage } from "./board.js";
import { h } from "./dom.js";
import type { Page } from "./dom.js";

type Tab = "board" | "archive";

const CSS = `
:root { --fg: #1c1f26; --muted: #6b7280; --card: #ffffff; --line: #d9dde3; --accent: #3b6fd8; --danger: #b42318; --sel: #e8efff; }
body { font-family: system-ui, sans-serif; color: var(--fg); margin: 0; }
.tabs { display: flex; gap: 8px; padding: 12px 16px; border-bottom: 1px solid var(--line); }
.tab { padding: 6px 14px; border: 1px solid var(--line); background: var(--card); border-radius: 6px; cursor: pointer; }
.tab[aria-selected="true"] { border-color: var(--accent); color: var(--accent); font-weight: 600; }
.page { padding: 16px; }
.board { display: flex; flex-wrap: wrap; gap: 16px; align-items: flex-start; }
.columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; flex: 3 1 560px; min-width: 0; }
.column { background: #f3f4f6; border-radius: 8px; padding: 10px; min-width: 0; }
.col-head { font-size: 1rem; margin: 4px 0 10px; }
.card-row { display: flex; align-items: center; gap: 4px; background: var(--card); border: 1px solid var(--line); border-radius: 6px; padding: 8px; margin-bottom: 8px; }
.card { flex: 1 1 0; min-width: 0; cursor: pointer; overflow-wrap: anywhere; }
.card.selected { color: var(--accent); font-weight: 600; }
.card-row button { flex: none; font-size: 0.75rem; padding: 2px 5px; }
.inline-form { display: flex; gap: 6px; flex-wrap: wrap; margin: 8px 0; }
.inline-form input { flex: 1 1 160px; min-width: 0; padding: 6px; }
.detail { flex: 1 1 260px; min-width: 0; border: 1px solid var(--line); border-radius: 8px; padding: 12px; background: var(--card); }
.detail h2 { font-size: 1.1rem; margin: 0 0 4px; overflow-wrap: anywhere; }
.item-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 4px 0; }
.muted { color: var(--muted); }
.error { color: var(--danger); }
.danger { margin-top: 12px; border-color: var(--danger); color: var(--danger); }
button:disabled { opacity: 0.45; cursor: not-allowed; }
.archive { max-width: 560px; }
.archived-row { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--line); padding: 8px 0; gap: 8px; }
@media (max-width: 480px) { .page { padding: 12px; } }
`;

function injectStyles(): void {
  if (document.getElementById("sprint-board-style")) return;
  const style = h("style", {}, CSS);
  style.id = "sprint-board-style";
  document.head.append(style);
}

/** Mounts the app: a row of two tabs and the open page under them. */
export default function mount(root: HTMLElement): void {
  injectStyles();
  const page = h("main", { class: "page" });
  const boardTab = h("button", { type: "button", class: "tab", testid: "tab-board", on: { click: () => show("board") } }, "Board");
  const archiveTab = h("button", { type: "button", class: "tab", testid: "tab-archive", on: { click: () => show("archive") } }, "Archive");
  let current: { tab: Tab; page: Page } | null = null;

  // Leaving a page discards it; opening one starts it afresh.
  const show = (tab: Tab): void => {
    if (current?.tab === tab) return;
    current?.page.dispose();
    page.replaceChildren();
    current = { tab, page: tab === "board" ? new BoardPage(page) : new ArchivePage(page) };
    boardTab.setAttribute("aria-selected", String(tab === "board"));
    archiveTab.setAttribute("aria-selected", String(tab === "archive"));
  };

  root.replaceChildren(h("nav", { class: "tabs", role: "tablist" }, boardTab, archiveTab), page);
  show("board");
}
