import { useState } from "react";
import { HelpPage, type HelpSeed } from "./pages/HelpPage";
import { IssuesPage } from "./pages/IssuesPage";
import { SettingsPage } from "./pages/SettingsPage";

type Page = "issues" | "help" | "settings";

export default function App() {
  const [page, setPage] = useState<Page>("issues");
  const [helpSeed, setHelpSeed] = useState<HelpSeed | null>(null);
  // The open-issue count outlives the issues page: it keeps the last number shown.
  const [openCount, setOpenCount] = useState<number | null>(null);

  function show(next: Page) {
    setHelpSeed(null);
    setPage(next);
  }

  function openRelatedHelp(seed: HelpSeed) {
    setHelpSeed(seed);
    setPage("help");
  }

  return (
    <div className="app">
      <nav className="tabs">
        <button type="button" data-testid="tab-issues" aria-pressed={page === "issues"} onClick={() => show("issues")}>
          {openCount === null ? "Issues" : `Issues (${openCount})`}
        </button>
        <button type="button" data-testid="tab-help" aria-pressed={page === "help"} onClick={() => show("help")}>
          Help
        </button>
        <button type="button" data-testid="tab-settings" aria-pressed={page === "settings"} onClick={() => show("settings")}>
          Settings
        </button>
      </nav>
      <main>
        {page === "issues" && <IssuesPage setOpenCount={setOpenCount} onOpenHelp={openRelatedHelp} />}
        {page === "help" && <HelpPage seed={helpSeed} />}
        {page === "settings" && <SettingsPage />}
      </main>
    </div>
  );
}
