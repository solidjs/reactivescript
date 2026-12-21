import { useCallback, useState } from "react";
import { HelpPage, type HelpSeed } from "./HelpPage";
import { IssuesPage } from "./IssuesPage";
import { SettingsPage } from "./SettingsPage";

type Page = "issues" | "help" | "settings";

export default function App() {
  const [page, setPage] = useState<Page>("issues");
  const [helpSeed, setHelpSeed] = useState<HelpSeed | null>(null);
  // the open-issue count outlives the issues page, so it lives here
  const [openCount, setOpenCount] = useState<number | null>(null);

  const adjustCount = useCallback((delta: number) => {
    setOpenCount(c => (c === null ? null : c + delta));
  }, []);

  const openHelp = useCallback((seed: HelpSeed) => {
    setHelpSeed(seed);
    setPage("help");
  }, []);

  // leaving a page discards it; opening a page starts it fresh
  function show(next: Page) {
    if (next === page) return;
    setHelpSeed(null);
    setPage(next);
  }

  return (
    <div>
      <nav>
        <button
          type="button"
          data-testid="tab-issues"
          aria-current={page === "issues" ? "page" : undefined}
          onClick={() => show("issues")}
        >
          {openCount === null ? "Issues" : `Issues (${openCount})`}
        </button>
        <button
          type="button"
          data-testid="tab-help"
          aria-current={page === "help" ? "page" : undefined}
          onClick={() => show("help")}
        >
          Help
        </button>
        <button
          type="button"
          data-testid="tab-settings"
          aria-current={page === "settings" ? "page" : undefined}
          onClick={() => show("settings")}
        >
          Settings
        </button>
      </nav>
      <main>
        {page === "issues" && (
          <IssuesPage onOpenLoaded={setOpenCount} onCountChange={adjustCount} onOpenHelp={openHelp} />
        )}
        {page === "help" && <HelpPage seed={helpSeed} />}
        {page === "settings" && <SettingsPage />}
      </main>
    </div>
  );
}
