import { btn, h } from "./dom.js";
import { startHelp } from "./help.js";
import { startIssues } from "./issues.js";
import { startSettings } from "./settings.js";
import { OpenCount } from "./shell.js";
import type { HelpHandoff, Instance, PageName, Shell } from "./shell.js";

/** Mounts the issue desk into `root` (the page's #app element). */
export default function mount(root: HTMLElement): void {
  const count = new OpenCount();
  const pageEl = h("main", { testid: "page" });

  const tabIssues = btn("Issues", "tab-issues", () => show("issues"));
  const tabHelp = btn("Help", "tab-help", () => show("help"));
  const tabSettings = btn("Settings", "tab-settings", () => show("settings"));
  const tabs: Record<PageName, HTMLButtonElement> = {
    issues: tabIssues,
    help: tabHelp,
    settings: tabSettings,
  };

  const shell: Shell = {
    count,
    openHelp: handoff => show("help", handoff),
  };

  let current: Instance | null = null;
  let currentName: PageName | null = null;

  // Leaving a page discards it: each show() starts the page afresh.
  function show(name: PageName, handoff?: HelpHandoff): void {
    if (name === currentName && handoff === undefined) return;
    current?.dispose();
    const page =
      name === "issues" ? startIssues(shell) : name === "help" ? startHelp(handoff) : startSettings();
    current = page;
    currentName = name;
    pageEl.replaceChildren(page.el);
    for (const key of Object.keys(tabs) as PageName[]) {
      if (key === name) tabs[key].setAttribute("aria-current", "page");
      else tabs[key].removeAttribute("aria-current");
    }
  }

  count.subscribe(v => {
    tabIssues.textContent = v === null ? "Issues" : `Issues (${v})`;
  });

  root.replaceChildren(h("nav", { testid: "tabs" }, tabIssues, tabHelp, tabSettings), pageEl);
  show("issues");
}
