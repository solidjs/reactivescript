import { useState } from "react";
import type { Hit } from "./api";
import IssuesPage from "./IssuesPage";
import HelpPage, { type HelpStart } from "./HelpPage";
import SettingsPage from "./SettingsPage";
import { nextSeq } from "./util";

const CSS = `
.app { font: 14px/1.4 system-ui, sans-serif; max-width: 1100px; margin: 0 auto; padding: 0 16px; color: #1b1b1f; background: #fff; }
.tabs { display: flex; gap: 4px; border-bottom: 1px solid #ccd; padding: 8px 0; }
.tabs [aria-selected="true"] { font-weight: 600; }
.columns { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr); gap: 16px; }
@media (max-width: 700px) { .columns { grid-template-columns: minmax(0, 1fr); } }
ul { padding-left: 0; list-style: none; }
.row, .hit { padding: 2px 0; }
.hit { cursor: pointer; }
.selected, .hit.selected { font-weight: 600; }
.link { background: none; border: none; padding: 0; color: #1a4fd6; cursor: pointer; text-align: left; font: inherit; }
.muted { color: #666; }
.error { color: #b3261e; }
.actions { margin: 6px 0; }
.label { background: #eef; border-radius: 4px; padding: 0 6px; }
input { font: inherit; }
`;

type Page = "issues" | "help" | "settings";
type Nav = { page: Page; key: number; help: HelpStart | null };

export default function App() {
  const [nav, setNav] = useState<Nav>({ page: "issues", key: 0, help: null });
  const [openCount, setOpenCount] = useState<number | null>(null);

  const openTab = (page: Page) => {
    if (nav.page === page) return;
    setNav({ page, key: nextSeq(), help: null });
  };
  const openHelp = (query: string, hits: Hit[], hit: Hit) => {
    setNav({ page: "help", key: nextSeq(), help: { query, hits, hit } });
  };

  return (
    <div className="app">
      <style>{CSS}</style>
      <nav className="tabs" role="tablist">
        <button data-testid="tab-issues" role="tab" aria-selected={nav.page === "issues"} onClick={() => openTab("issues")}>
          {openCount === null ? "Issues" : `Issues (${openCount})`}
        </button>
        <button data-testid="tab-help" role="tab" aria-selected={nav.page === "help"} onClick={() => openTab("help")}>
          Help
        </button>
        <button data-testid="tab-settings" role="tab" aria-selected={nav.page === "settings"} onClick={() => openTab("settings")}>
          Settings
        </button>
      </nav>
      <main>
        {nav.page === "issues" && <IssuesPage key={nav.key} onOpenCount={setOpenCount} onOpenHelp={openHelp} />}
        {nav.page === "help" && <HelpPage key={nav.key} start={nav.help} />}
        {nav.page === "settings" && <SettingsPage key={nav.key} />}
      </main>
    </div>
  );
}
