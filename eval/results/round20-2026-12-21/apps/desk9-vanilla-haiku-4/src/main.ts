import { button, h, type PageCtx } from "./dom.js";
import { mountHelp, type HelpStart } from "./help.js";
import { mountIssues } from "./issues.js";
import { mountSettings } from "./settings.js";

type PageName = "issues" | "help" | "settings";

export default function mount(root: HTMLElement): void {
  let openCount: number | null = null;
  let active: PageName | null = null;
  let dispose: (() => void) | null = null;

  const tabs: Record<PageName, HTMLButtonElement> = {
    issues: button("tab-issues", "Issues", () => show("issues")),
    help: button("tab-help", "Help", () => show("help")),
    settings: button("tab-settings", "Settings", () => show("settings")),
  };
  const pageEl = h("main", { class: "page" });
  root.replaceChildren(h("nav", { class: "tabs" }, tabs.issues, tabs.help, tabs.settings), pageEl);

  const ctx: PageCtx = {
    setOpenCount(n: number): void {
      openCount = n;
      renderTabs();
    },
    openHelp(query: string, hit: { id: number; name: string }): void {
      show("help", { query, hit });
    },
  };

  function renderTabs(): void {
    tabs.issues.textContent = openCount === null ? "Issues" : `Issues (${openCount})`;
    for (const name of Object.keys(tabs) as PageName[]) {
      tabs[name].setAttribute("aria-pressed", String(name === active));
    }
  }

  function show(page: PageName, start?: HelpStart): void {
    if (page === active && start === undefined) return;
    // Leaving a page discards it: its callbacks are switched off by its dispose.
    if (dispose !== null) dispose();
    dispose = null;
    active = page;
    const host = h("section", { class: `page page-${page}` });
    pageEl.replaceChildren(host);
    if (page === "issues") dispose = mountIssues(host, ctx);
    else if (page === "help") dispose = mountHelp(host, start ?? null);
    else dispose = mountSettings(host);
    renderTabs();
  }

  show("issues");
}
