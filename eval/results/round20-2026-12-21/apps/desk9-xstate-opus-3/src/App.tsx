import { useMachine } from "@xstate/react";
import { appMachine } from "./appMachine";
import { IssuesPage } from "./IssuesPage";
import { HelpPage } from "./HelpPage";
import { SettingsPage } from "./SettingsPage";

export default function App() {
  const [snapshot, send] = useMachine(appMachine);
  const { openCount } = snapshot.context;
  const { issues, help, settings } = snapshot.children;

  const tab = (page: "issues" | "help" | "settings", label: string) => (
    <button
      type="button"
      data-testid={`tab-${page}`}
      aria-current={snapshot.matches(page) ? "page" : undefined}
      onClick={() => send({ type: `tab.${page}` })}
    >
      {label}
    </button>
  );

  return (
    <div className="app">
      <nav aria-label="Pages">
        {tab("issues", openCount === null ? "Issues" : `Issues (${openCount})`)}
        {tab("help", "Help")}
        {tab("settings", "Settings")}
      </nav>
      <main>
        {snapshot.matches("issues") && issues && <IssuesPage actor={issues} />}
        {snapshot.matches("help") && help && <HelpPage actor={help} />}
        {snapshot.matches("settings") && settings && <SettingsPage actor={settings} />}
      </main>
    </div>
  );
}
