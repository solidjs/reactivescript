import { useMachine } from "@xstate/react";
import { appMachine, openCount } from "./machines/app";
import { IssuesPage } from "./IssuesPage";
import { HelpPage } from "./HelpPage";
import { SettingsPage } from "./SettingsPage";

export default function App() {
  const [snapshot, send] = useMachine(appMachine);
  const count = openCount(snapshot.context);
  const { issuesPage, helpPage, settingsPage } = snapshot.children;
  const closingIds = snapshot.context.closes.map(c => c.id);

  return (
    <div className="app">
      <nav className="tabs">
        <button
          type="button"
          data-testid="tab-issues"
          aria-pressed={snapshot.matches("issues")}
          onClick={() => send({ type: "tab.issues" })}
        >
          {count === null ? "Issues" : `Issues (${count})`}
        </button>
        <button
          type="button"
          data-testid="tab-help"
          aria-pressed={snapshot.matches("help")}
          onClick={() => send({ type: "tab.help" })}
        >
          Help
        </button>
        <button
          type="button"
          data-testid="tab-settings"
          aria-pressed={snapshot.matches("settings")}
          onClick={() => send({ type: "tab.settings" })}
        >
          Settings
        </button>
      </nav>
      <main>
        {snapshot.matches("issues") && issuesPage && (
          <IssuesPage
            actor={issuesPage}
            closingIds={closingIds}
            onOpenRelated={(query, hitId) => send({ type: "related.open", query, hitId })}
          />
        )}
        {snapshot.matches("help") && helpPage && <HelpPage actor={helpPage} />}
        {snapshot.matches("settings") && settingsPage && <SettingsPage actor={settingsPage} />}
      </main>
    </div>
  );
}
