import { useState } from "react";
import HelpPage from "./HelpPage";
import IssuesPage from "./IssuesPage";
import SettingsPage from "./SettingsPage";

type Page =
  | { name: "issues" }
  | { name: "help"; query: string; hit: number | null }
  | { name: "settings" };

const css = `
.app { font: 14px/1.4 system-ui, sans-serif; max-width: 72rem; margin: 0 auto; padding: 1rem; }
.tabs { display: flex; gap: .25rem; border-bottom: 1px solid #ccc; margin-bottom: 1rem; }
.tabs button[aria-selected="true"] { font-weight: 600; border-bottom: 2px solid currentColor; }
.columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr)); gap: 1rem; }
.columns ul { list-style: none; padding: 0; margin: 0; }
.row { padding: .15rem 0; }
.row.selected > .link { font-weight: 600; }
.link { background: none; border: 0; padding: 0; color: inherit; cursor: pointer; text-align: left; font: inherit; }
.link:hover { text-decoration: underline; }
.error { color: #b00020; }
.inline { margin: .5rem 0; }
.actions > * { margin: .25rem .25rem .25rem 0; }
.chips li { display: inline-block; margin-right: .5rem; }
.field { display: inline-block; margin: 0 1rem .5rem 0; }
`;

export default function App() {
  const [page, setPage] = useState<Page>({ name: "issues" });
  const [visit, setVisit] = useState(0);
  const [openCount, setOpenCount] = useState<number | null>(null);

  const go = (next: Page) => {
    setPage(next);
    setVisit(v => v + 1);
  };
  const tab = (name: Page["name"]) => {
    if (page.name === name) return;
    go(name === "help" ? { name, query: "", hit: null } : { name });
  };

  return (
    <div className="app">
      <style>{css}</style>
      <nav className="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          data-testid="tab-issues"
          aria-selected={page.name === "issues"}
          onClick={() => tab("issues")}
        >
          {openCount === null ? "Issues" : `Issues (${openCount})`}
        </button>
        <button
          type="button"
          role="tab"
          data-testid="tab-help"
          aria-selected={page.name === "help"}
          onClick={() => tab("help")}
        >
          Help
        </button>
        <button
          type="button"
          role="tab"
          data-testid="tab-settings"
          aria-selected={page.name === "settings"}
          onClick={() => tab("settings")}
        >
          Settings
        </button>
      </nav>
      <main key={visit} role="tabpanel">
        {page.name === "issues" && (
          <IssuesPage
            onOpenCount={setOpenCount}
            onOpenHelp={(query, hit) => go({ name: "help", query, hit })}
          />
        )}
        {page.name === "help" && <HelpPage initialQuery={page.query} initialHit={page.hit} />}
        {page.name === "settings" && <SettingsPage />}
      </main>
    </div>
  );
}
