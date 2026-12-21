import { useMachine } from "@xstate/react";
import { appMachine } from "./machines/app";
import { IssuesPage } from "./pages/IssuesPage";
import { HelpPage } from "./pages/HelpPage";
import { SettingsPage } from "./pages/SettingsPage";
import { css } from "./styles";

export default function App() {
  const [snapshot, send] = useMachine(appMachine);
  const { openCount } = snapshot.context;
  const tabs = [
    { key: "issues", label: openCount === null ? "Issues" : `Issues (${openCount})` },
    { key: "help", label: "Help" },
    { key: "settings", label: "Settings" },
  ] as const;
  const { issuesPage, helpPage, settingsPage } = snapshot.children;

  return (
    <div className="desk">
      <style>{css}</style>
      <nav className="tabs" role="tablist" aria-label="Pages">
        {tabs.map(tab => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            data-testid={`tab-${tab.key}`}
            aria-selected={snapshot.matches(tab.key)}
            onClick={() => send({ type: `tab.${tab.key}` })}
          >
            {tab.label}
          </button>
        ))}
      </nav>
      <main className="page">
        {issuesPage && <IssuesPage key={issuesPage.sessionId} actor={issuesPage} />}
        {helpPage && <HelpPage key={helpPage.sessionId} actor={helpPage} />}
        {settingsPage && <SettingsPage key={settingsPage.sessionId} actor={settingsPage} />}
      </main>
    </div>
  );
}
