import { h, replace } from "./dom.js";
import { mountIssues } from "./issues.js";
import { mountHelp, type HelpStart } from "./help.js";
import { mountSettings } from "./settings.js";

type Page = "issues" | "help" | "settings";

const STYLE = `
.desk { font: 14px/1.4 system-ui, sans-serif; color: #1d1d1f; max-width: 960px; margin: 0 auto; padding: 8px 16px; }
.desk [hidden] { display: none !important; }
.desk .tabs { display: flex; gap: 4px; border-bottom: 1px solid #ccc; margin-bottom: 12px; flex-wrap: wrap; }
.desk .tabs button { border: 1px solid transparent; border-bottom: none; background: none; padding: 6px 12px; cursor: pointer; border-radius: 4px 4px 0 0; }
.desk .tabs button[aria-selected="true"] { border-color: #ccc; background: #fff; font-weight: 600; }
.desk .issues { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr); gap: 16px; }
@media (max-width: 700px) { .desk .issues { grid-template-columns: minmax(0, 1fr); } }
.desk ul { list-style: none; padding: 0; margin: 0; }
.desk .row { display: flex; gap: 6px; align-items: center; padding: 2px 0; flex-wrap: wrap; }
.desk .row .issue { flex: 1 1 auto; text-align: left; background: none; border: none; padding: 4px; cursor: pointer; }
.desk .row .issue.selected { font-weight: 600; background: #eef3ff; }
.desk .error { color: #b00020; }
.desk .muted { color: #666; }
.desk .controls { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin: 6px 0; }
.desk section { margin: 8px 0; }
.desk .hit { cursor: pointer; padding: 2px 4px; }
.desk .hit.selected { font-weight: 600; }
.desk .label-chip { display: inline-flex; gap: 4px; align-items: center; margin: 2px 6px 2px 0; }
.desk .pending { opacity: 0.7; }
`;

export default function mount(root: HTMLElement): void {
  if (!document.getElementById("desk-style")) {
    document.head.appendChild(h("style", { id: "desk-style" }, STYLE));
  }

  let current: Page = "issues";
  let dispose: (() => void) | null = null;
  let openCount: number | null = null;

  const tabs: Record<Page, HTMLButtonElement> = {
    issues: h("button", { type: "button", role: "tab", testid: "tab-issues" }),
    help: h("button", { type: "button", role: "tab", testid: "tab-help" }, "Help"),
    settings: h("button", { type: "button", role: "tab", testid: "tab-settings" }, "Settings"),
  };
  const page = h("div", { role: "tabpanel" });

  const renderCount = () => {
    const text = openCount === null ? "Issues" : `Issues (${openCount})`;
    if (tabs.issues.textContent !== text) tabs.issues.textContent = text;
  };

  const setCount = (n: number) => {
    openCount = n;
    renderCount();
  };

  const open = (p: Page, helpStart?: HelpStart) => {
    if (dispose) dispose();
    dispose = null;
    current = p;
    for (const [k, b] of Object.entries(tabs) as [Page, HTMLButtonElement][]) {
      b.setAttribute("aria-selected", String(k === current));
    }
    replace(page);
    const host = h("div");
    page.appendChild(host);
    if (p === "issues") {
      dispose = mountIssues(host, {
        setCount,
        openHelp: start => open("help", start),
      });
    } else if (p === "help") {
      dispose = mountHelp(host, helpStart);
    } else {
      dispose = mountSettings(host);
    }
  };

  tabs.issues.addEventListener("click", () => open("issues"));
  tabs.help.addEventListener("click", () => open("help"));
  tabs.settings.addEventListener("click", () => open("settings"));

  renderCount();
  replace(
    root,
    h(
      "div",
      { class: "desk" },
      h("nav", { class: "tabs", role: "tablist", "aria-label": "Pages" }, tabs.issues, tabs.help, tabs.settings),
      page,
    ),
  );
  open("issues");
}
