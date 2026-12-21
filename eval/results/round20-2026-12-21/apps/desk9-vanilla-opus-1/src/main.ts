import { el, setChildren, setText } from "./dom.js";
import { mountHelp, type HelpInit } from "./help.js";
import { mountIssues } from "./issues.js";
import { mountSettings } from "./settings.js";
import * as store from "./store.js";

type Page = "issues" | "help" | "settings";

export default function mount(root: HTMLElement): void {
  let page: Page | null = null;
  let unmount: (() => void) | null = null;

  const tabIssues = el("button", { testid: "tab-issues", type: "button", onclick: () => go("issues") }, "Issues");
  const tabHelp = el("button", { testid: "tab-help", type: "button", onclick: () => go("help") }, "Help");
  const tabSettings = el("button", { testid: "tab-settings", type: "button", onclick: () => go("settings") }, "Settings");
  const view = el("main", { class: "page" });

  setChildren(root, el("nav", { class: "tabs" }, tabIssues, tabHelp, tabSettings), view);

  function renderTabs(): void {
    const n = store.openCount();
    setText(tabIssues, n === null ? "Issues" : `Issues (${n})`);
    for (const [p, b] of [["issues", tabIssues], ["help", tabHelp], ["settings", tabSettings]] as const) {
      b.setAttribute("aria-current", page === p ? "page" : "false");
    }
  }
  store.subscribe(renderTabs);

  function go(p: Page, helpInit?: HelpInit): void {
    if (p === page && !helpInit) return;
    if (unmount) unmount();
    unmount = null;
    page = p;
    const container = el("div", {});
    setChildren(view, container);
    if (p === "issues") unmount = mountIssues(container, (query, hits, selectedId) => go("help", { query, hits, selectedId }));
    else if (p === "help") unmount = mountHelp(container, helpInit);
    else unmount = mountSettings(container);
    renderTabs();
  }

  go("issues");
}
