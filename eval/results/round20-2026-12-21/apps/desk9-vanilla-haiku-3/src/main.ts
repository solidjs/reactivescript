import type { App, HelpStart } from "./app.js";
import { h } from "./dom.js";
import { mountHelp } from "./help.js";
import { mountIssues } from "./issues.js";
import { mountSettings } from "./settings.js";

type Page = "issues" | "help" | "settings";
const PAGES: Page[] = ["issues", "help", "settings"];

export default function mount(root: HTMLElement): void {
  const tabs = {} as Record<Page, HTMLButtonElement>;
  for (const page of PAGES) {
    tabs[page] = h("button", { testid: `tab-${page}`, onClick: () => show(page) });
  }
  const nav = h("nav", { cls: "tabs" }, tabs.issues, tabs.help, tabs.settings);
  const pageEl = h("main", { cls: "page" });
  root.replaceChildren(nav, pageEl);

  let current: Page | null = null;
  let dispose: (() => void) | null = null;
  // null until the open issues have loaded once; then the last count the issues page showed.
  let openCount: number | null = null;

  const app: App = {
    openHelp: (start: HelpStart) => show("help", start),
    setOpenCount(n: number) {
      openCount = n;
      renderTabs();
    },
    adjustOpenCount(delta: number) {
      if (openCount === null) return;
      openCount = Math.max(0, openCount + delta);
      renderTabs();
    },
  };

  function renderTabs(): void {
    tabs.issues.textContent = openCount === null ? "Issues" : `Issues (${openCount})`;
    tabs.help.textContent = "Help";
    tabs.settings.textContent = "Settings";
    for (const page of PAGES) {
      if (page === current) tabs[page].setAttribute("aria-current", "page");
      else tabs[page].removeAttribute("aria-current");
    }
  }

  // Leaving a page discards it: the page is disposed and the next visit starts fresh.
  function show(page: Page, start?: HelpStart): void {
    if (page === current && start === undefined) return;
    if (dispose) dispose();
    dispose = null;
    pageEl.replaceChildren();
    current = page;
    renderTabs();
    if (page === "issues") dispose = mountIssues(pageEl, app);
    else if (page === "help") dispose = mountHelp(pageEl, start);
    else dispose = mountSettings(pageEl);
  }

  show("issues");
}
