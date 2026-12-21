import { archivePage } from "./archive.js";
import { boardPage } from "./board.js";
import { Page, h, replaceChildren } from "./dom.js";

const CSS = `
.sb { font: 14px/1.4 system-ui, sans-serif; color: #1d2430; max-width: 1200px; margin: 0 auto; padding: 16px; }
.sb .tabs { display: flex; gap: 4px; border-bottom: 1px solid #d5dae1; margin-bottom: 16px; }
.sb .tabs button { border: 0; background: none; padding: 8px 14px; cursor: pointer; border-bottom: 2px solid transparent; font: inherit; }
.sb .tabs button[aria-selected="true"] { border-bottom-color: #2f6fed; font-weight: 600; }
.sb .board-layout { display: grid; grid-template-columns: 1fr 300px; gap: 16px; align-items: start; }
.sb .columns { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.sb .col, .sb .detail { background: #f4f6f9; border-radius: 8px; padding: 10px; }
.sb .col-head { font-size: 15px; margin: 0 0 8px; }
.sb .card-row { display: flex; gap: 6px; align-items: center; background: #fff; border: 1px solid #dfe3ea; border-radius: 6px; padding: 6px; margin-bottom: 6px; list-style: none; }
.sb .card-row.pending { opacity: .6; }
.sb .card { flex: 1; min-width: 0; overflow-wrap: anywhere; cursor: pointer; }
.sb .card.selected { font-weight: 600; color: #2f6fed; }
.sb .moves { display: flex; gap: 2px; }
.sb button { font: inherit; padding: 3px 8px; border: 1px solid #c5ccd6; border-radius: 4px; background: #fff; cursor: pointer; }
.sb button:disabled { opacity: .4; cursor: not-allowed; }
.sb button.danger { color: #b42318; }
.sb input[type=text] { font: inherit; padding: 4px 6px; border: 1px solid #c5ccd6; border-radius: 4px; min-width: 0; flex: 1; }
.sb form { display: flex; gap: 6px; margin: 8px 0; }
.sb .error { color: #b42318; margin: 4px 0; }
.sb .muted { color: #6b7380; margin: 4px 0; }
.sb .items { padding: 0; margin: 0; }
.sb .item-row { display: flex; gap: 6px; align-items: center; padding: 2px 0; list-style: none; }
.sb .item-row .item { flex: 1; }
.sb .progress { margin-top: 6px; color: #444c58; }
.sb .detail-title { font-size: 16px; margin: 0; overflow-wrap: anywhere; }
@media (max-width: 900px) { .sb .board-layout, .sb .columns { grid-template-columns: 1fr; } }
`;

type PageName = "board" | "archive";

export default function mount(root: HTMLElement): void {
  if (!document.getElementById("sprint-board-style")) {
    const style = h("style", { id: "sprint-board-style" }, CSS);
    document.head.appendChild(style);
  }

  const tabBoard = h("button", { testid: "tab-board", type: "button", role: "tab" }, "Board");
  const tabArchive = h("button", { testid: "tab-archive", type: "button", role: "tab" }, "Archive");
  const main = h("main", {});
  replaceChildren(root, [h("div", { class: "sb" }, h("nav", { class: "tabs", role: "tablist" }, tabBoard, tabArchive), main)]);

  let current: Page | null = null;
  let currentName: PageName | null = null;

  function open(name: PageName): void {
    if (current) current.dispose();
    current = name === "board" ? boardPage() : archivePage();
    currentName = name;
    replaceChildren(main, [current.el]);
    tabBoard.setAttribute("aria-selected", String(currentName === "board"));
    tabArchive.setAttribute("aria-selected", String(currentName === "archive"));
  }

  tabBoard.addEventListener("click", () => {
    if (currentName !== "board") open("board");
  });
  tabArchive.addEventListener("click", () => {
    if (currentName !== "archive") open("archive");
  });

  open("board");
}
