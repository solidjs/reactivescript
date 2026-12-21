import { button, node } from "./dom.js";
import { createHelpPage } from "./help.js";
import { createIssuesPage } from "./issues.js";
import { createSettingsPage } from "./settings.js";
import type { HelpSeed, Page, Shell } from "./shell.js";

type PageName = "issues" | "help" | "settings";

const TABS: readonly { name: PageName; label: string }[] = [
  { name: "issues", label: "Issues" },
  { name: "help", label: "Help" },
  { name: "settings", label: "Settings" },
];

export default function mount(root: HTMLElement): void {
  const nav = node("nav");
  const content = node("main");
  const tabs = new Map<PageName, HTMLButtonElement>();
  let page: Page | null = null;
  let active: PageName | null = null;

  const shell: Shell = {
    setOpenCount(count) {
      const issuesTab = tabs.get("issues");
      if (issuesTab !== undefined) {
        issuesTab.textContent = count === null ? "Issues" : `Issues (${count})`;
      }
    },
    openHelp(seed: HelpSeed) {
      show("help", seed);
    },
  };

  function show(name: PageName, seed?: HelpSeed): void {
    // Leaving a page discards it; opening it again starts it afresh.
    page?.dispose();
    const next: Page =
      name === "issues" ? createIssuesPage(shell)
      : name === "help" ? createHelpPage(seed)
      : createSettingsPage();
    page = next;
    active = name;
    content.replaceChildren(next.root);
    for (const [tabName, tab] of tabs) {
      if (tabName === name) {
        tab.setAttribute("aria-current", "page");
      } else {
        tab.removeAttribute("aria-current");
      }
    }
  }

  for (const tab of TABS) {
    const element = button(`tab-${tab.name}`, tab.label, () => {
      if (active !== tab.name) show(tab.name);
    });
    tabs.set(tab.name, element);
    nav.append(element);
  }

  root.replaceChildren(nav, content);
  show("issues");
}
