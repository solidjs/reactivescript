import { mountArchive } from "./archive";
import { mountBoard } from "./board";
import { el } from "./dom";

type Page = "board" | "archive";

const CSS = `
.sb { font: 14px/1.4 system-ui, sans-serif; color: #1d2330; max-width: 1200px; margin: 0 auto; padding: 12px; }
.sb nav { display: flex; gap: 4px; border-bottom: 1px solid #d5d9e0; margin-bottom: 12px; }
.sb nav button { border: 0; background: none; padding: 8px 14px; cursor: pointer; border-bottom: 2px solid transparent; font: inherit; }
.sb nav button[aria-selected="true"] { border-bottom-color: #3060d0; font-weight: 600; }
.sb button { font: inherit; }
.sb .board-layout { display: grid; grid-template-columns: minmax(0, 3fr) minmax(240px, 1fr); gap: 12px; align-items: start; }
.sb .board { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
@media (max-width: 800px) { .sb .board-layout, .sb .board { grid-template-columns: 1fr; } }
.sb .col, .sb .detail { background: #f3f5f8; border-radius: 6px; padding: 8px; }
.sb h2 { font-size: 15px; margin: 4px 0 8px; }
.sb h3 { font-size: 13px; margin: 12px 0 4px; }
.sb .card-row, .sb .item-row { display: flex; gap: 4px; align-items: center; flex-wrap: wrap; margin-bottom: 6px; }
.sb .card { flex: 1 1 auto; text-align: left; background: #fff; border: 1px solid #d5d9e0; border-radius: 4px; padding: 6px 8px; cursor: pointer; min-width: 0; overflow-wrap: anywhere; }
.sb .card.static { cursor: default; }
.sb .card[aria-pressed="true"] { border-color: #3060d0; box-shadow: 0 0 0 1px #3060d0; }
.sb .pending { opacity: .6; font-style: italic; }
.sb .moves { display: flex; gap: 2px; }
.sb .moves button, .sb .item-row button { font-size: 12px; padding: 2px 6px; }
.sb .add-row { display: flex; gap: 4px; margin-top: 8px; }
.sb .add-row input { flex: 1 1 auto; min-width: 0; padding: 4px 6px; }
.sb .error { color: #b3261e; margin: 4px 0; }
.sb .muted { color: #6b7280; margin: 4px 0; }
.sb .errors:empty { display: none; }
`;

export default function mount(root: HTMLElement): void {
  if (!document.getElementById("sb-style")) {
    document.head.append(el("style", { id: "sb-style" }, CSS));
  }
  root.replaceChildren();
  const tabs: Record<Page, HTMLButtonElement> = {
    board: el("button", { type: "button", testid: "tab-board", role: "tab" }, "Board"),
    archive: el("button", { type: "button", testid: "tab-archive", role: "tab" }, "Archive"),
  };
  const main = el("main", { role: "tabpanel" });
  root.append(el("div", { class: "sb" }, el("nav", { role: "tablist", "aria-label": "Pages" }, tabs.board, tabs.archive), main));

  let page: Page | null = null;
  let current: { dispose(): void } | null = null;
  function open(p: Page): void {
    if (p === page) return;
    current?.dispose();
    main.replaceChildren();
    page = p;
    for (const k of Object.keys(tabs) as Page[]) tabs[k].setAttribute("aria-selected", String(k === p));
    current = p === "board" ? mountBoard(main) : mountArchive(main);
  }
  tabs.board.addEventListener("click", () => open("board"));
  tabs.archive.addEventListener("click", () => open("archive"));
  open("board");
}
