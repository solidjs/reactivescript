import { useMachine } from "@xstate/react";
import { HelpPage } from "./HelpPage";
import { IssuesPage } from "./IssuesPage";
import { SettingsPage } from "./SettingsPage";
import { appMachine, type Page } from "./machines/app";
import { styles } from "./styles";

const TABS: Page[] = ["issues", "help", "settings"];

export default function App() {
  const [snapshot, send] = useMachine(appMachine);
  const { openCount } = snapshot.context;
  const { issues, help, settings } = snapshot.children;

  const label = (page: Page) => {
    if (page === "issues") return openCount === null ? "Issues" : `Issues (${openCount})`;
    return page === "help" ? "Help" : "Settings";
  };

  return (
    <div className="desk">
      <style>{styles}</style>
      <nav className="tabs" role="tablist">
        {TABS.map(page => (
          <button
            key={page}
            type="button"
            role="tab"
            data-testid={`tab-${page}`}
            aria-selected={snapshot.matches(page)}
            onClick={() => send({ type: "tab", page })}
          >
            {label(page)}
          </button>
        ))}
      </nav>
      <main>
        {snapshot.matches("issues") && issues && (
          <IssuesPage
            key={issues.sessionId}
            actor={issues}
            onOpenRelated={helpInput => send({ type: "related.open", help: helpInput })}
          />
        )}
        {snapshot.matches("help") && help && <HelpPage key={help.sessionId} actor={help} />}
        {snapshot.matches("settings") && settings && <SettingsPage key={settings.sessionId} actor={settings} />}
      </main>
    </div>
  );
}
