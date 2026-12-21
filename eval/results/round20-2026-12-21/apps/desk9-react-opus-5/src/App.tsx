import { useState, useSyncExternalStore } from "react";
import { createIssueStore, openCount } from "./issueStore";
import IssuesPage from "./IssuesPage";
import HelpPage from "./HelpPage";
import type { HelpInit } from "./HelpPage";
import SettingsPage from "./SettingsPage";
import "./app.css";

type Page = { name: "issues" } | { name: "help"; init: HelpInit | null } | { name: "settings" };

export default function App() {
  const [store] = useState(createIssueStore);
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const count = openCount(snap);
  const [page, setPage] = useState<Page>({ name: "issues" });
  // Every navigation mounts the page afresh: leaving a page discards it.
  const [visit, setVisit] = useState(0);
  const go = (next: Page) => {
    setPage(next);
    setVisit(v => v + 1);
  };

  return (
    <div className="app">
      <nav className="tabs" role="tablist">
        <button data-testid="tab-issues" role="tab" aria-selected={page.name === "issues"} onClick={() => go({ name: "issues" })}>
          {count === null ? "Issues" : `Issues (${count})`}
        </button>
        <button data-testid="tab-help" role="tab" aria-selected={page.name === "help"} onClick={() => go({ name: "help", init: null })}>
          Help
        </button>
        <button data-testid="tab-settings" role="tab" aria-selected={page.name === "settings"} onClick={() => go({ name: "settings" })}>
          Settings
        </button>
      </nav>
      <main key={visit}>
        {page.name === "issues" && <IssuesPage store={store} onOpenHelp={init => go({ name: "help", init })} />}
        {page.name === "help" && <HelpPage init={page.init} />}
        {page.name === "settings" && <SettingsPage />}
      </main>
    </div>
  );
}
