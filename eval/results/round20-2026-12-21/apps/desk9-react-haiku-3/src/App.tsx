import { useState } from "react";
import HelpPage, { type HelpSeed } from "./HelpPage";
import IssuesPage from "./IssuesPage";
import SettingsPage from "./SettingsPage";

type Page = "issues" | "help" | "settings";

export default function App() {
  const [page, setPage] = useState<Page>("issues");
  const [openCount, setOpenCount] = useState<number | null>(null);
  const [helpSeed, setHelpSeed] = useState<HelpSeed | null>(null);

  function showPage(next: Page) {
    setHelpSeed(null);
    setPage(next);
  }

  function openHelp(seed: HelpSeed) {
    setHelpSeed(seed);
    setPage("help");
  }

  const issuesLabel = openCount === null ? "Issues" : `Issues (${openCount})`;

  return (
    <div>
      <nav aria-label="Pages">
        <button
          type="button"
          data-testid="tab-issues"
          aria-current={page === "issues" ? "page" : undefined}
          onClick={() => showPage("issues")}
        >
          {issuesLabel}
        </button>
        <button
          type="button"
          data-testid="tab-help"
          aria-current={page === "help" ? "page" : undefined}
          onClick={() => showPage("help")}
        >
          Help
        </button>
        <button
          type="button"
          data-testid="tab-settings"
          aria-current={page === "settings" ? "page" : undefined}
          onClick={() => showPage("settings")}
        >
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
