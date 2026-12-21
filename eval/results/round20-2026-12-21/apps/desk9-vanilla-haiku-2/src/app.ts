import { h } from "./dom";
import { mountHelp } from "./help";
import { mountIssues } from "./issues";
import { mountSettings } from "./settings";
import type { HelpInit, PageName, Shell } from "./shell";

/** Builds the tabs and the page area inside `root`, and opens the issues page. */
export function mountApp(root: HTMLElement): void {
  const issuesTab = h("button", { testid: "tab-issues", onClick: () => shell.go("issues") }, "Issues");
  const helpTab = h("button", { testid: "tab-help", onClick: () => shell.go("help") }, "Help");
  const settingsTab = h("button", { testid: "tab-settings", onClick: () => shell.go("settings") }, "Settings");
  const tabs: Record<PageName, HTMLButtonElement> = { issues: issuesTab, help: helpTab, settings: settingsTab };
  const page = h("main", {});
  root.replaceChildren(h("nav", {}, issuesTab, helpTab, settingsTab), page);

  // The open-issue count lives here, not on the issues page, so it survives leaving that page.
  let openCount: number | null = null;
  let current: PageName | null = null;
  let dispose: (() => void) | null = null;

  function renderTabs(): void {
    issuesTab.textContent = openCount === null ? "Issues" : `Issues (${openCount})`;
    for (const name of Object.keys(tabs) as PageName[]) {
      if (name === current) tabs[name].setAttribute("aria-current", "page");
      else tabs[name].removeAttribute("aria-current");
    }
  }

  function show(name: PageName, init?: HelpInit): void {
    const old = dispose;
    dispose = null;
    if (old) old(); // leaving a page discards it
    page.replaceChildren();
    current = name;
    renderTabs();
    if (name === "issues") dispose = mountIssues(page, shell);
    else if (name === "help") dispose = mountHelp(page, init);
    else dispose = mountSettings(page);
  }

  const shell: Shell = {
    go(name, init) {
      if (name === current && init === undefined) return;
      show(name, init);
    },
    setOpenCount(n) {
      openCount = n;
      renderTabs();
    },
    adjustOpenCount(delta) {
      if (openCount === null) return;
      openCount = Math.max(0, openCount + delta);
      renderTabs();
    },
  };

  show("issues");
}
