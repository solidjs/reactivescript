// The app: two tabs above one page. A page is mounted fresh when its tab opens and discarded when the other tab opens.
import "../styles.css";
import { mountArchive } from "./archive.js";
import { mountBoard } from "./board.js";
import { h } from "./dom.js";

type Page = "board" | "archive";

const mounts: Record<Page, (root: HTMLElement) => () => void> = {
  board: mountBoard,
  archive: mountArchive,
};

/** Mounts the whole app into `root`. */
export default function mount(root: HTMLElement): void {
  const tabs: Record<Page, HTMLButtonElement> = {
    board: h("button", { type: "button", "data-testid": "tab-board", "aria-selected": "true" }, "Board"),
    archive: h("button", { type: "button", "data-testid": "tab-archive", "aria-selected": "false" }, "Archive"),
  };
  const page = h("main", { class: "page" });
  root.append(h("header", { class: "tabs" }, tabs.board, tabs.archive), page);

  let current: Page | null = null;
  let discard: (() => void) | null = null;

  function open(name: Page): void {
    if (name === current) return;
    if (discard) discard();
    page.replaceChildren();
    discard = mounts[name](page);
    current = name;
    for (const key of Object.keys(tabs) as Page[]) {
      tabs[key].setAttribute("aria-selected", String(key === name));
    }
  }

  tabs.board.addEventListener("click", () => open("board"));
  tabs.archive.addEventListener("click", () => open("archive"));
  open("board");
}
