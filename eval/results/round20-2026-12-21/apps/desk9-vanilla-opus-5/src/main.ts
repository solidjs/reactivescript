import { h, type Page } from "./dom.js";
import { issuesPage } from "./issues.js";
import { helpPage, type HelpSeed } from "./help.js";
import { settingsPage } from "./settings.js";

type Tab = "issues" | "help" | "settings";

const STYLE = `
.desk { font: 14px/1.4 system-ui, sans-serif; color: #1d1d1f; }
.desk nav { display: flex; gap: 4px; margin-bottom: 12px; }
.desk nav button[aria-selected="true"] { font-weight: 600; }
.desk .cols { display: flex; gap: 16px; flex-wrap: wrap; }
.desk .list { list-style: none; padding: 0; min-width: 260px; }
.desk .list li { display: flex; gap: 6px; align-items: center; padding: 2px 0; }
.desk .issue { cursor: pointer; flex: 1; }
.desk .issue.selected, .desk li.selected { font-weight: 600; }
.desk .detail { flex: 1; min-width: 260px; }
.desk .error { color: #b00020; }
.desk .chip { display: inline-flex; gap: 4px; margin-right: 8px; }
.desk .actions { display: flex; gap: 6px; flex-wrap: wrap; margin: 6px 0; }
.desk .help li { cursor: pointer; }
`;

export default function mount(root: HTMLElement): void {
  let count: number | null = null;
  let current: Page | null = null;
  let tab: Tab = "issues";

  const tabIssues = h("button", { testid: "tab-issues", onClick: () => show("issues") });
  const tabHelp = h("button", { testid: "tab-help", text: "Help", onClick: () => show("help") });
  const tabSettings = h("button", { testid: "tab-settings", text: "Settings", onClick: () => show("settings") });
  const pageSlot = h("main");
  const style = h("style", { text: STYLE });
  root.replaceChildren(h("div", { cls: "desk" }, style, h("nav", {}, tabIssues, tabHelp, tabSettings), pageSlot));

  function renderTabs() {
    tabIssues.textContent = count === null ? "Issues" : `Issues (${count})`;
    for (const [b, t] of [[tabIssues, "issues"], [tabHelp, "help"], [tabSettings, "settings"]] as const) {
      b.setAttribute("aria-selected", String(t === tab));
    }
  }

  function show(next: Tab, seed?: HelpSeed) {
    current?.dispose();
    tab = next;
    if (next === "issues") {
      const page: Page = issuesPage({
        getCount: () => count,
        setCount: n => { if (current === page || current === null) { count = n; renderTabs(); } },
        openHelp: s => show("help", s),
      });
      current = page;
    } else if (next === "help") current = helpPage(seed);
    else current = settingsPage();
    pageSlot.replaceChildren(current.el);
    renderTabs();
  }

  show("issues");
}
