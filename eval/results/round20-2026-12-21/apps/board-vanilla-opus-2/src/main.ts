import { createArchive } from "./archive.js";
import { createBoard } from "./board.js";
import { button, el, type Page } from "./dom.js";
import { STYLE } from "./style.js";

type Tab = "board" | "archive";

export default function mount(root: HTMLElement): void {
  if (!document.getElementById("sprint-board-style")) {
    const style = document.createElement("style");
    style.id = "sprint-board-style";
    style.textContent = STYLE;
    document.head.append(style);
  }

  const tabBoard = button("tab-board", "Board", () => open("board"), "tab");
  const tabArchive = button("tab-archive", "Archive", () => open("archive"), "tab");
  const nav = el("nav", { cls: "tabs" }, tabBoard, tabArchive);
  nav.setAttribute("role", "tablist");
  tabBoard.setAttribute("role", "tab");
  tabArchive.setAttribute("role", "tab");
  const host = el("main", { cls: "page" });
  root.replaceChildren(el("div", { cls: "app" }, el("header", { cls: "top" }, el("h1", { text: "Sprint board" }), nav), host));

  let current: Page | null = null;
  let tab: Tab | null = null;

  function open(next: Tab): void {
    if (tab === next && current) return;
    current?.dispose();
    current = next === "board" ? createBoard() : createArchive();
    tab = next;
    host.replaceChildren(current.root);
    tabBoard.setAttribute("aria-selected", String(next === "board"));
    tabArchive.setAttribute("aria-selected", String(next === "archive"));
  }

  open("board");
}
