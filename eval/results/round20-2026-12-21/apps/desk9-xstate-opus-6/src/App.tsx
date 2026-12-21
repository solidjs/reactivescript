import { useMachine } from "@xstate/react";
import { appMachine } from "./appMachine";
import { HelpPage } from "./HelpPage";
import { IssuesPage } from "./IssuesPage";
import { SettingsPage } from "./SettingsPage";
import { css } from "./styles";

export default function App() {
  const [snapshot, send] = useMachine(appMachine);
  const { openCount } = snapshot.context;
  const { issues, help, settings } = snapshot.children;

  return (
    <div className="desk">
      <style>{css}</style>
      <nav className="tabs" role="tablist" aria-label="Pages">
        <button
          type="button"
          role="tab"
          aria-selected={snapshot.matches("issues")}
          data-testid="tab-issues"
          onClick={() => send({ type: "tab.issues" })}
        >
          {openCount === null ? "Issues" : `Issues (${openCount})`}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={snapshot.matches("help")}
          data-testid="tab-help"
          onClick={() => send({ type: "tab.help" })}
        >
          Help
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={snapshot.matches("settings")}
          data-testid="tab-settings"
          onClick={() => send({ type: "tab.settings" })}
        >
          Settings
        </button>
      </nav>
      <main className="page">
        {snapshot.matches("issues") && issues && <IssuesPage key={issues.sessionId} actor={issues} />}
        {snapshot.matches("help") && help && <HelpPage key={help.sessionId} actor={help} />}
        {snapshot.matches("settings") && settings && <SettingsPage key={settings.sessionId} actor={settings} />}
      </main>
    </div>
  );
}
