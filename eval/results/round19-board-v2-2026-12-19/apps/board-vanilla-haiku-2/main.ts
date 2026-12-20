// Entry point: two tabs, one page on screen at a time. Leaving a page stops it and discards its state.
import { mountBoard } from "./board.js";
import { mountArchive } from "./archive.js";
import { h } from "./dom.js";

type Page = "board" | "archive";

const mounts: Record<Page, (root: HTMLElement) => () => void> = {
  board: mountBoard,
  archive: mountArchive,
};

/** Mount the whole app (tabs and the open page) into `root`. */
export default function mount(root: HTMLElement): void {
  const pages: Page[] = ["board", "archive"];
  const tabs = {} as Record<Page, HTMLButtonElement>;
  const page = h("main", { id: "page" });
  for (const name of pages) {
    tabs[name] = h("button", {
      type: "button",
      role: "tab",
      "data-testid": `tab-${name}`,
      text: name === "board" ? "Board" : "Archive",
      on: { click: () => show(name) },
    });
  }
  root.replaceChildren(h("header", { class: "tabs", role: "tablist" }, [tabs.board, tabs.archive]), page);

  let current: { name: Page; stop: () => void } | null = null;

  function show(name: Page): void {
    if (current && current.name === name) return;
    if (current) current.stop();
    page.replaceChildren();
    current = { name, stop: mounts[name](page) };
    for (const key of pages) {
      tabs[key].setAttribute("aria-selected", String(key === name));
      tabs[key].classList.toggle("active", key === name);
    }
  }

  show("board");
}
