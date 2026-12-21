import { useCallback, useState } from "react";
import type { Hit } from "./api.js";
import IssuesPage from "./IssuesPage";
import HelpPage from "./HelpPage";
import SettingsPage from "./SettingsPage";

const CSS = `:root { font-family: system-ui, sans-serif; color: #1d1d1f; background: #fafafa; }
body { margin: 0; }
.app { max-width: 1000px; margin: 0 auto; padding: 16px; }
.tabs { display: flex; gap: 4px; border-bottom: 1px solid #ccc; margin-bottom: 16px; }
.tabs button { border: none; background: none; padding: 8px 12px; cursor: pointer; }
.tabs button[aria-selected="true"] { border-bottom: 2px solid #2563eb; font-weight: 600; }
.toolbar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 12px; }
button[aria-pressed="true"] { font-weight: 600; }
.panes { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr); gap: 16px; }
@media (max-width: 640px) { .panes { grid-template-columns: 1fr; } }
.rows, .labels, ul { list-style: none; padding: 0; margin: 0; }
.row { display: flex; gap: 4px; align-items: center; padding: 2px 0; }
.issue, .hit { flex: 1; text-align: left; background: none; border: none; cursor: pointer; padding: 4px; }
.row.selected .issue, .hit.selected { background: #e0e7ff; }
.error { color: #b91c1c; }
.muted { color: #666; }
`;

type Page = "issues" | "help" | "settings";
type HelpStart = { query: string; selected: number | null };
type Count = { n: number | null; live: boolean };

export default function App() {
  const [page, setPage] = useState<Page>("issues");
  // Bumped whenever a page is opened, so that opening it starts it afresh.
  const [visit, setVisit] = useState(0);
  const [helpStart, setHelpStart] = useState<HelpStart>({ query: "", selected: null });
  const [count, setCount] = useState<Count>({ n: null, live: false });

  const onOpenCount = useCallback((n: number | null) => {
    setCount(c => {
      if (n === null) return c.live ? { ...c, live: false } : c;
      return c.live && c.n === n ? c : { n, live: true };
    });
  }, []);

  // While the open list is on screen it reports the count itself; otherwise a declined close puts its row back.
  const onCloseDeclined = useCallback(() => {
    setCount(c => (c.live || c.n === null ? c : { ...c, n: c.n + 1 }));
  }, []);

  const open = (p: Page) => {
    if (p === "help") setHelpStart({ query: "", selected: null });
    setPage(p);
    setVisit(v => v + 1);
  };

  const onOpenHelp = useCallback((query: string, hit: Hit) => {
    setHelpStart({ query, selected: hit.id });
    setPage("help");
    setVisit(v => v + 1);
  }, []);

  return (
    <div className="app">
      <style>{CSS}</style>
      <nav className="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={page === "issues"}
          data-testid="tab-issues"
          onClick={() => open("issues")}
        >
          {count.n === null ? "Issues" : `Issues (${count.n})`}
        </button>
        <button type="button" role="tab" aria-selected={page === "help"} data-testid="tab-help" onClick={() => open("help")}>
          Help
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={page === "settings"}
          data-testid="tab-settings"
          onClick={() => open("settings")}
        >
          Settings
        </button>
      </nav>
      <main>
        {page === "issues" && (
          <IssuesPage key={visit} onOpenCount={onOpenCount} onCloseDeclined={onCloseDeclined} onOpenHelp={onOpenHelp} />
        )}
        {page === "help" && (
          <HelpPage key={visit} initialQuery={helpStart.query} initialSelected={helpStart.selected} />
        )}
        {page === "settings" && <SettingsPage key={visit} />}
      </main>
    </div>
  );
}
