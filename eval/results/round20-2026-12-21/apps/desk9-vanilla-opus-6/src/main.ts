import { el, fill } from "./dom.js";
import type { AppContext, HelpSeed, Page } from "./context.js";
import { mountIssues } from "./issues.js";
import { mountHelp } from "./help.js";
import { mountSettings } from "./settings.js";

type Tab = "issues" | "help" | "settings";

const STYLE = `
.desk{font:14px/1.4 system-ui,sans-serif;color:#1d1d1f;max-width:960px;margin:0 auto;padding:12px 16px}
.desk button{font:inherit;cursor:pointer}
.desk input[type=text]{font:inherit;padding:2px 6px}
.desk .tabs{display:flex;gap:4px;border-bottom:1px solid #ccc;margin-bottom:12px}
.desk .tabs button{border:1px solid #ccc;border-bottom:none;background:#f4f4f4;padding:6px 12px;border-radius:6px 6px 0 0}
.desk .tabs button[aria-selected=true]{background:#fff;font-weight:600}
.desk .issues{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:16px}
@media (max-width:640px){.desk .issues{grid-template-columns:1fr}}
.desk ul{list-style:none;padding:0;margin:4px 0}
.desk .row{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:2px 0}
.desk .issue{flex:1;text-align:left;background:none;border:1px solid transparent;padding:2px 4px}
.desk .issue.selected{border-color:#88a;background:#eef}
.desk .error{color:#b00020}
.desk .muted{color:#666}
.desk .section{margin:10px 0}
.desk .hit{cursor:pointer}
.desk .hit.selected{font-weight:600}
.desk .label{display:inline-block;background:#eee;border-radius:8px;padding:0 6px;margin-right:2px}
`;

export default function mount(root: HTMLElement): void {
  if (!document.getElementById("desk-style")) {
    document.head.appendChild(el("style", { id: "desk-style" }, STYLE));
  }

  let openCount: number | null = null;
  let epoch = 0;
  let current: Tab = "issues";
  let page: Page | null = null;

  const tabIssues = el("button", { type: "button", testid: "tab-issues", role: "tab" }, "Issues");
  const tabHelp = el("button", { type: "button", testid: "tab-help", role: "tab" }, "Help");
  const tabSettings = el("button", { type: "button", testid: "tab-settings", role: "tab" }, "Settings");
  const tabs: Record<Tab, HTMLButtonElement> = { issues: tabIssues, help: tabHelp, settings: tabSettings };
  const nav = el("div", { class: "tabs", role: "tablist" }, tabIssues, tabHelp, tabSettings);
  const container = el("div", { role: "tabpanel" });
  fill(root, el("div", { class: "desk" }, nav, container));

  const renderCount = () => {
    tabIssues.textContent = openCount === null ? "Issues" : `Issues (${openCount})`;
  };

  const ctx: AppContext = {
    setOpenCount(n, fresh) {
      if (fresh) epoch++;
      openCount = n;
      renderCount();
    },
    adjustOpenCount(delta) {
      if (openCount === null) return;
      openCount = Math.max(0, openCount + delta);
      renderCount();
    },
    countEpoch: () => epoch,
    openHelp(seed) {
      show("help", seed);
    },
  };

  function show(tab: Tab, seed?: HelpSeed): void {
    page?.dispose();
    page = null;
    current = tab;
    for (const [name, b] of Object.entries(tabs)) b.setAttribute("aria-selected", String(name === tab));
    fill(container);
    if (tab === "issues") page = mountIssues(container, ctx);
    else if (tab === "help") page = mountHelp(container, ctx, seed);
    else page = mountSettings(container);
  }

  for (const [name, b] of Object.entries(tabs) as [Tab, HTMLButtonElement][]) {
    b.addEventListener("click", () => {
      if (name !== current) show(name);
    });
  }

  renderCount();
  show("issues");
}
