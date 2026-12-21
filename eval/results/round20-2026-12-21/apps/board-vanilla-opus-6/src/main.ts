import { createArchivePage } from "./archive.js";
import { createBoardPage, type Page } from "./board.js";
import { h } from "./dom.js";

const CSS = `
.sb { font: 14px/1.4 system-ui, sans-serif; color: #1d2330; max-width: 1100px; margin: 0 auto; padding: 12px; }
.sb nav { display: flex; gap: 6px; margin-bottom: 12px; }
.sb nav button[aria-selected="true"] { background: #1d2330; color: #fff; }
.sb button { font: inherit; padding: 3px 9px; border: 1px solid #b8c0cc; border-radius: 5px; background: #fff; cursor: pointer; }
.sb button:disabled { opacity: .4; cursor: not-allowed; }
.sb input { font: inherit; padding: 3px 6px; border: 1px solid #b8c0cc; border-radius: 5px; min-width: 0; flex: 1; }
.sb .board-layout { display: flex; gap: 12px; flex-wrap: wrap; }
.sb .columns { display: flex; gap: 10px; flex: 3 1 560px; }
.sb .column { flex: 1; background: #f2f4f7; border-radius: 8px; padding: 8px; min-width: 0; }
.sb .col-head { font-size: 15px; margin: 0 0 6px; }
.sb .cards, .sb .items { list-style: none; margin: 0; padding: 0; }
.sb .card-row { background: #fff; border: 1px solid #dde2e8; border-radius: 6px; padding: 6px; margin-bottom: 6px; display: flex; flex-wrap: wrap; gap: 4px; align-items: center; justify-content: space-between; }
.sb .card { cursor: pointer; word-break: break-word; }
.sb .card.selected { font-weight: 600; }
.sb .pending { color: #7a8394; font-style: italic; }
.sb .moves { display: flex; gap: 2px; }
.sb .mv { padding: 1px 6px; }
.sb .add-row, .sb .row { display: flex; gap: 6px; margin: 6px 0; }
.sb .detail { flex: 1 1 260px; border: 1px solid #dde2e8; border-radius: 8px; padding: 10px; align-self: flex-start; }
.sb .detail-title { font-weight: 600; font-size: 15px; }
.sb .item-row { display: flex; gap: 6px; justify-content: space-between; align-items: center; padding: 2px 0; }
.sb .error { color: #b3261e; margin: 4px 0; }
.sb .muted { color: #7a8394; margin: 4px 0; }
.sb .danger { color: #b3261e; }
`;

export default function mount(root: HTMLElement): void {
  if (!document.getElementById("sprint-board-css")) {
    const style = document.createElement("style");
    style.id = "sprint-board-css";
    style.textContent = CSS;
    document.head.append(style);
  }

  type Name = "board" | "archive";
  let current: { name: Name; page: Page } | null = null;
  const container = h("main");
  const tabs: Record<Name, HTMLButtonElement> = {
    board: h("button", { testid: "tab-board", text: "Board", onClick: () => open("board") }),
    archive: h("button", { testid: "tab-archive", text: "Archive", onClick: () => open("archive") }),
  };
  const nav = h("nav", {}, tabs.board, tabs.archive);
  nav.setAttribute("role", "tablist");
  for (const t of Object.values(tabs)) t.setAttribute("role", "tab");

  function open(name: Name): void {
    if (current?.name === name) return;
    current?.page.dispose();
    const page = name === "board" ? createBoardPage() : createArchivePage();
    current = { name, page };
    container.replaceChildren(page.el);
    for (const [n, t] of Object.entries(tabs)) t.setAttribute("aria-selected", String(n === name));
  }

  const app = h("div", { cls: "sb" }, nav, container);
  root.replaceChildren(app);
  open("board");
}
