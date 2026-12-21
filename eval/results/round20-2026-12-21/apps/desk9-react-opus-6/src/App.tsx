import { useState } from "react";
import type { Issue } from "./api.js";
import { IssuesPage } from "./IssuesPage";
import { HelpPage } from "./HelpPage";
import { SettingsPage } from "./SettingsPage";
import { applyOps, errorMessage, nextSeq, type HelpInit, type IssueOp, type RunIssueOp, type Snapshot } from "./shared";

type PageName = "issues" | "help" | "settings";
type PageState = { name: PageName; key: number; help?: HelpInit };

export default function App() {
  const [page, setPage] = useState<PageState>({ name: "issues", key: 0 });
  const [openList, setOpenList] = useState<Snapshot<Issue[]> | null>(null);
  const [ops, setOps] = useState<IssueOp[]>([]);

  const go = (name: PageName, help?: HelpInit) => {
    if (name === page.name && !help) return;
    setPage({ name, key: nextSeq(), help });
  };

  const runIssueOp: RunIssueOp = (issueId, kind, value, call, onDecline) => {
    const id = nextSeq();
    setOps(prev => [...prev, { id, issueId, kind, value, status: "pending", doneSeq: 0 }]);
    call().then(
      answer => {
        const doneSeq = nextSeq();
        setOps(prev =>
          prev.map(o => (o.id === id ? { ...o, status: "accepted", doneSeq, value: answer ?? o.value } : o)),
        );
      },
      (e: unknown) => {
        setOps(prev => prev.filter(o => o.id !== id));
        onDecline(errorMessage(e));
      },
    );
  };

  const openCount = openList ? applyOps(openList.data, openList.seq, ops, true).length : null;

  return (
    <div className="app">
      <style>{CSS}</style>
      <nav className="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={page.name === "issues"}
          data-testid="tab-issues"
          onClick={() => go("issues")}
        >
          {openCount === null ? "Issues" : `Issues (${openCount})`}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={page.name === "help"}
          data-testid="tab-help"
          onClick={() => go("help")}
        >
          Help
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={page.name === "settings"}
          data-testid="tab-settings"
          onClick={() => go("settings")}
        >
          Settings
        </button>
      </nav>
      <main>
        {page.name === "issues" && (
          <IssuesPage
            key={page.key}
            openList={openList}
            setOpenList={setOpenList}
            ops={ops}
            runIssueOp={runIssueOp}
            openHelp={init => go("help", init)}
          />
        )}
        {page.name === "help" && <HelpPage key={page.key} init={page.help} />}
        {page.name === "settings" && <SettingsPage key={page.key} />}
      </main>
    </div>
  );
}

const CSS = `
.app { font-family: system-ui, sans-serif; max-width: 960px; margin: 0 auto; padding: 16px; }
.tabs { display: flex; gap: 8px; margin-bottom: 16px; }
.tabs [aria-selected="true"] { font-weight: bold; }
.issues { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
@media (max-width: 640px) { .issues { grid-template-columns: 1fr; } }
.app ul { list-style: none; padding: 0; margin: 0; }
.app li { margin: 4px 0; }
.error { color: #b00020; }
.link { background: none; border: none; padding: 0; cursor: pointer; text-align: left; font: inherit; color: inherit; }
.toolbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 8px 0; }
.app section { margin-top: 12px; }
`;
