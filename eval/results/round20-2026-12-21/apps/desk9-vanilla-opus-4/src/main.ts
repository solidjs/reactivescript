import { el, type Page } from "./dom.js";
import { mountIssues } from "./issues.js";
import { mountHelp, type HelpInit } from "./help.js";
import { mountSettings } from "./settings.js";

type Tab = "issues" | "help" | "settings";

export default function mount(root: HTMLElement): void {
  let current: Tab | null = null;
  let page: Page | null = null;

  const tabIssues = el("button", { testid: "tab-issues", text: "Issues", onClick: () => show("issues") });
  const tabHelp = el("button", { testid: "tab-help", text: "Help", onClick: () => show("help") });
  const tabSettings = el("button", { testid: "tab-settings", text: "Settings", onClick: () => show("settings") });
  const tabs = el("nav", { className: "tabs" }, tabIssues, tabHelp, tabSettings);
  tabs.setAttribute("role", "tablist");
  const main = el("main", { className: "content" });

  function setOpenCount(n: number): void {
    tabIssues.textContent = `Issues (${n})`;
  }

  function show(tab: Tab, helpInit?: HelpInit): void {
    if (tab === current && !helpInit) return;
    page?.dispose();
    page = null;
    current = tab;
    for (const [t, b] of [["issues", tabIssues], ["help", tabHelp], ["settings", tabSettings]] as const) {
      b.setAttribute("aria-selected", String(t === tab));
      b.setAttribute("role", "tab");
    }
    if (tab === "issues") page = mountIssues({ setOpenCount, openHelp: init => show("help", init) });
    else if (tab === "help") page = mountHelp(helpInit);
    else page = mountSettings();
    main.replaceChildren(page.root);
  }

  root.replaceChildren(tabs, main);
  show("issues");
}
