import { useState } from "react";
import { HelpPage, type HelpSeed } from "./HelpPage";
import { IssuesPage } from "./IssuesPage";
import { SettingsPage } from "./SettingsPage";

type Page = "issues" | "help" | "settings";

const EMPTY_SEED: HelpSeed = { query: "", id: null };

export default function App() {
  const [page, setPage] = useState<Page>("issues");
  // The open-issue count outlives the issues page, so the tab keeps the last number it showed.
  const [openCount, setOpenCount] = useState<number | null>(null);
  const [helpSeed, setHelpSeed] = useState<HelpSeed>(EMPTY_SEED);

  const go = (next: Page) => {
    setHelpSeed(EMPTY_SEED);
    setPage(next);
  };

  const openHelp = (query: string, id: number) => {
    setHelpSeed({ query, id });
    setPage("help");
  };

  const issuesLabel = openCount === null ? "Issues" : `Issues (${openCount})`;

  return (
    <div className="app">
      <nav className="tabs" aria-label="Pages">
        <button data-testid="tab-issues" aria-current={page === "issues" ? "page" : undefined} onClick={() => go("issues")}>
          {issuesLabel}
        </button>
        <button data-testid="tab-help" aria-current={page === "help" ? "page" : undefined} onClick={() => go("help")}>
          Help
        </button>
        <button data-testid="tab-settings" aria-current={page === "settings" ? "page" : undefined} onClick={() => go("settings")}>
          Settings
        </button>
      </nav>
      <main>
        {page === "issues" && <IssuesPage setOpenCount={setOpenCount} onOpenHelp={openHelp} />}
        {page === "help" && <HelpPage seed={helpSeed} />}
        {page === "settings" && <SettingsPage />}
      </main>
    </div>
  );
}
