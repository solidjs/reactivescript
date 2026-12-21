import { useMachine } from "@xstate/react";
import { HelpPage } from "./pages/HelpPage.js";
import { IssuesPage } from "./pages/IssuesPage.js";
import { SettingsPage } from "./pages/SettingsPage.js";
import { appMachine } from "./machines/app.js";

export default function App() {
  const [snap, send] = useMachine(appMachine);
  const { openCount, helpIntent } = snap.context;

  return (
    <div>
      <nav>
        <button type="button" data-testid="tab-issues" onClick={() => send({ type: "GO_ISSUES" })}>
          {openCount === undefined ? "Issues" : `Issues (${openCount})`}
        </button>
        <button type="button" data-testid="tab-help" onClick={() => send({ type: "GO_HELP" })}>
          Help
        </button>
        <button type="button" data-testid="tab-settings" onClick={() => send({ type: "GO_SETTINGS" })}>
          Settings
        </button>
      </nav>

      {/* Each page is a fresh mount: leaving it discards its machine and its state. */}
      {snap.matches("issues") && <IssuesPage app={send} />}
      {snap.matches("help") && <HelpPage intent={helpIntent} />}
      {snap.matches("settings") && <SettingsPage />}
    </div>
  );
}
