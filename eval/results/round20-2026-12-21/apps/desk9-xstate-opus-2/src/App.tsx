import { useActorRef, useSelector } from "@xstate/react";
import { appMachine } from "./machines/app";
import { HelpPage } from "./pages/HelpPage";
import { IssuesPage } from "./pages/IssuesPage";
import { SettingsPage } from "./pages/SettingsPage";

const styles = `
.desk { font: 14px/1.45 system-ui, sans-serif; color: #1d2330; max-width: 1100px; margin: 0 auto; padding: 16px; }
.desk button { font: inherit; padding: 4px 10px; border: 1px solid #c5cad3; border-radius: 6px; background: #fff; cursor: pointer; }
.desk button:hover { background: #f1f3f6; }
.desk button[aria-pressed="true"], .desk button[aria-current="true"], .desk button[aria-current="page"] { background: #e3ebff; border-color: #7d9cf0; }
.desk input { font: inherit; padding: 4px 8px; border: 1px solid #c5cad3; border-radius: 6px; }
.tabs { display: flex; gap: 6px; border-bottom: 1px solid #dde1e7; padding-bottom: 8px; margin-bottom: 12px; }
.toolbar { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin-bottom: 12px; }
.segmented { display: inline-flex; gap: 4px; }
.columns { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr); gap: 16px; }
@media (max-width: 720px) { .columns { grid-template-columns: minmax(0, 1fr); } }
.panel { border: 1px solid #dde1e7; border-radius: 8px; padding: 12px; min-height: 80px; }
.rows, .hits, .comments, .chips { list-style: none; margin: 0; padding: 0; }
.row { display: flex; gap: 6px; align-items: center; padding: 4px 0; }
.row-main { flex: 1; text-align: left; }
.hit { width: 100%; text-align: left; margin: 2px 0; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { display: inline-flex; gap: 4px; align-items: center; background: #f1f3f6; border-radius: 12px; padding: 2px 4px 2px 10px; }
.actions, .inline-form { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0; }
.sub { border-top: 1px solid #eef0f3; margin-top: 10px; padding-top: 6px; }
.sub h3 { font-size: 13px; margin: 4px 0; color: #5a6272; }
.muted { color: #5a6272; }
.error { color: #b3261e; }
.field { display: flex; gap: 8px; align-items: center; margin: 8px 0; flex-wrap: wrap; }
`;

export default function App() {
  const app = useActorRef(appMachine);
  const page = useSelector(app, (s) => (s.matches("issues") ? "issues" : s.matches("help") ? "help" : "settings"));
  const openCount = useSelector(app, (s) => s.context.openCount);
  const issues = useSelector(app, (s) => s.children.issues);
  const help = useSelector(app, (s) => s.children.help);
  const settings = useSelector(app, (s) => s.children.settings);

  return (
    <div className="desk">
      <style>{styles}</style>
      <nav className="tabs" aria-label="Pages">
        <button data-testid="tab-issues" aria-current={page === "issues" ? "page" : undefined} onClick={() => app.send({ type: "tab.issues" })}>
          {openCount === null ? "Issues" : `Issues (${openCount})`}
        </button>
        <button data-testid="tab-help" aria-current={page === "help" ? "page" : undefined} onClick={() => app.send({ type: "tab.help" })}>
          Help
        </button>
        <button data-testid="tab-settings" aria-current={page === "settings" ? "page" : undefined} onClick={() => app.send({ type: "tab.settings" })}>
          Settings
        </button>
      </nav>
      <main>
        {page === "issues" && issues && (
          <IssuesPage
            key={issues.id + issues.sessionId}
            actor={issues}
            onOpenRelated={(query, hits, hitId) => app.send({ type: "related.open", query, hits, hitId })}
          />
        )}
        {page === "help" && help && <HelpPage key={help.sessionId} actor={help} />}
        {page === "settings" && settings && <SettingsPage key={settings.sessionId} actor={settings} />}
      </main>
    </div>
  );
}
