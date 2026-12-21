import { h } from "./dom.js";
import { helpPage } from "./help.js";
import { issuesPage } from "./issues.js";
import { settingsPage } from "./settings.js";
import type { Page, Shell } from "./shell.js";

type PageName = "issues" | "help" | "settings";

const STYLE = `
.desk { font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; color: #1d1f23; background: #fff; max-width: 1100px; margin: 0 auto; padding: 16px; box-sizing: border-box; }
.desk * { box-sizing: border-box; }
.desk .tabs { display: flex; gap: 8px; flex-wrap: wrap; border-bottom: 1px solid #d8dbe2; margin-bottom: 16px; }
.desk button { font: inherit; padding: 6px 12px; border: 1px solid #c3c8d2; border-radius: 6px; background: #f6f7f9; color: inherit; cursor: pointer; }
.desk button:hover { background: #eceef2; }
.desk button:focus-visible, .desk input:focus-visible { outline: 2px solid #2456d6; outline-offset: 2px; }
.desk button[aria-current="page"], .desk button[aria-pressed="true"] { background: #2456d6; border-color: #2456d6; color: #fff; }
.desk input { font: inherit; padding: 6px 8px; border: 1px solid #c3c8d2; border-radius: 6px; max-width: 100%; }
.desk .tabs button { border-bottom-left-radius: 0; border-bottom-right-radius: 0; border-bottom-color: transparent; }
.desk .toolbar { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; margin-bottom: 12px; }
.desk .segmented { display: inline-flex; gap: 0; }
.desk .segmented button { border-radius: 0; }
.desk .segmented button:first-child { border-radius: 6px 0 0 6px; }
.desk .segmented button:last-child { border-radius: 0 6px 6px 0; }
.desk .split { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); gap: 16px; }
.desk .plain { list-style: none; padding: 0; margin: 0; }
.desk .row { display: flex; gap: 6px; align-items: center; margin-bottom: 6px; }
.desk .row .issue { flex: 1; text-align: left; min-width: 0; overflow-wrap: anywhere; }
.desk .status { color: #5b6270; margin: 4px 0; }
.desk .error { color: #b42318; margin: 4px 0; }
.desk .detail-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin: 8px 0; }
.desk .detail-head { display: flex; gap: 8px; align-items: center; justify-content: space-between; }
.desk .chips { display: flex; gap: 8px; flex-wrap: wrap; list-style: none; padding: 0; }
.desk .chips li { display: inline-flex; gap: 4px; align-items: center; }
.desk .settings-form > * { margin: 8px 0; }
.desk .count, .desk .preview { color: #5b6270; }
.desk h3 { margin: 16px 0 4px; font-size: 1rem; }
@media (max-width: 640px) { .desk .split { grid-template-columns: minmax(0, 1fr); } }
@media (prefers-color-scheme: dark) {
  .desk { color: #e8eaed; background: #16181d; }
  .desk button { background: #22262e; border-color: #444a56; color: #e8eaed; }
  .desk button:hover { background: #2c313b; }
  .desk button[aria-current="page"], .desk button[aria-pressed="true"] { background: #5b84e8; border-color: #5b84e8; color: #fff; }
  .desk input { background: #1b1e25; border-color: #444a56; color: #e8eaed; }
  .desk .tabs { border-bottom-color: #363b46; }
  .desk .status, .desk .count, .desk .preview { color: #9aa3b2; }
  .desk .error { color: #ff8b82; }
}
`;

export default function mount(root: HTMLElement): void {
  if (document.getElementById("issue-desk-style") === null) {
    document.head.append(h("style", { id: "issue-desk-style" }, STYLE));
  }
  root.classList.add("desk");

  let openCount: number | null = null;
  let active: PageName | null = null;
  let page: Page | null = null;

  const tabButtons: Record<PageName, HTMLButtonElement> = {
    issues: h("button", { type: "button", "data-testid": "tab-issues", onclick: () => go("issues") }, "Issues"),
    help: h("button", { type: "button", "data-testid": "tab-help", onclick: () => go("help") }, "Help"),
    settings: h("button", { type: "button", "data-testid": "tab-settings", onclick: () => go("settings") }, "Settings"),
  };
  const host = h("main", { class: "page" });
  root.replaceChildren(h("nav", { class: "tabs", "aria-label": "Pages" }, tabButtons.issues, tabButtons.help, tabButtons.settings), host);

  function renderTabs(): void {
    tabButtons.issues.textContent = openCount === null ? "Issues" : `Issues (${openCount})`;
    for (const name of ["issues", "help", "settings"] as const) {
      if (active === name) tabButtons[name].setAttribute("aria-current", "page");
      else tabButtons[name].removeAttribute("aria-current");
    }
  }

  const shell: Shell = {
    setOpenCount(n) {
      openCount = n;
      renderTabs();
    },
    adjustOpenCount(delta) {
      if (openCount === null) return;
      openCount = Math.max(0, openCount + delta);
      renderTabs();
    },
    openHelp(query, hitId) {
      show("help", { query, hitId });
    },
  };

  function show(name: PageName, start?: { query: string; hitId: number }): void {
    // Leaving a page discards it: its in-flight answers are ignored from here on.
    page?.dispose();
    page = null;
    active = name;
    if (name === "issues") page = issuesPage(host, shell);
    else if (name === "help") page = helpPage(host, shell, start);
    else page = settingsPage(host);
    renderTabs();
  }

  function go(name: PageName): void {
    if (active !== name) show(name);
  }

  show("issues");
}
