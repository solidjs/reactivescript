import { fill, h, setText } from "./dom.js";
import { mountHelp } from "./help.js";
import { mountIssues } from "./issues.js";
import type { HelpInit } from "./issues.js";
import { mountSettings } from "./settings.js";

type Page = "issues" | "help" | "settings";

const STYLE = `
.desk { font: 14px/1.4 system-ui, sans-serif; color: #1d1d1f; max-width: 1100px; margin: 0 auto; padding: 12px 16px; }
.desk .tabs { display: flex; gap: 4px; border-bottom: 1px solid #ccc; margin-bottom: 12px; }
.desk .tabs button { border: 1px solid transparent; border-bottom: none; background: none; padding: 6px 12px; cursor: pointer; font: inherit; }
.desk .tabs button[aria-selected="true"] { border-color: #ccc; background: #fff; font-weight: 600; margin-bottom: -1px; }
.desk .bar, .desk .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 6px 0; }
.desk .columns { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px; }
@media (max-width: 700px) { .desk .columns { grid-template-columns: minmax(0, 1fr); } }
.desk .issue-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 4px 0; border-bottom: 1px solid #eee; }
.desk .issue { flex: 1 1 auto; cursor: pointer; min-width: 0; overflow-wrap: anywhere; }
.desk .issue[aria-current="true"] { font-weight: 600; }
.desk .error { color: #b00020; }
.desk .muted { color: #666; }
.desk .label { display: inline-flex; gap: 4px; align-items: center; background: #eef; border-radius: 10px; padding: 1px 6px; margin: 2px; }
.desk .hits li { cursor: pointer; }
.desk button[aria-pressed="true"] { font-weight: 600; }
.desk input { font: inherit; padding: 3px 6px; max-width: 100%; }
.desk h4 { margin: 12px 0 4px; }
`;

export default function mount(root: HTMLElement): void {
  let page: Page = "issues";
  let dispose: (() => void) | null = null;
  let count: number | null = null;

  const tabIssues = h("button", { testid: "tab-issues", text: "Issues", onClick: () => open("issues") });
  const tabHelp = h("button", { testid: "tab-help", text: "Help", onClick: () => open("help") });
  const tabSettings = h("button", { testid: "tab-settings", text: "Settings", onClick: () => open("settings") });
  const tabs: Record<Page, HTMLButtonElement> = { issues: tabIssues, help: tabHelp, settings: tabSettings };
  for (const t of Object.values(tabs)) t.setAttribute("role", "tab");
  const content = h("main", { cls: "page" });

  const style = h("style", { text: STYLE });
  const nav = h("nav", { cls: "tabs" }, tabIssues, tabHelp, tabSettings);
  nav.setAttribute("role", "tablist");
  fill(root, style, h("div", { cls: "desk" }, nav, content));

  function setCount(n: number) {
    count = n;
    setText(tabIssues, `Issues (${count})`);
  }

  function open(next: Page, helpInit?: HelpInit) {
    if (next === page && dispose && !helpInit) return;
    if (dispose) dispose();
    dispose = null;
    page = next;
    for (const [p, t] of Object.entries(tabs)) t.setAttribute("aria-selected", String(p === page));
    const holder = h("div");
    fill(content, holder);
    if (next === "issues") {
      dispose = mountIssues(holder, { setCount, openHelp: init => open("help", init) });
    } else if (next === "help") {
      dispose = mountHelp(holder, helpInit);
    } else {
      dispose = mountSettings(holder);
    }
  }

  open("issues");
}
