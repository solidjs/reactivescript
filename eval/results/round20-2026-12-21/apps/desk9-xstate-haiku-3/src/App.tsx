import { useMachine } from "@xstate/react";
import { useMemo } from "react";
import { appMachine } from "./machines/appMachine";
import { HelpPage } from "./pages/HelpPage";
import { IssuesPage } from "./pages/IssuesPage";
import { SettingsPage } from "./pages/SettingsPage";

export default function App() {
  const [snap, send] = useMachine(appMachine);
  const count = snap.context.openCount;
  const nav = useMemo(
    () => ({
      onOpenCount: (n: number) => send({ type: "count.set", count: n }),
      openHelp: (query: string, id: number) => send({ type: "help.open", query, id }),
    }),
    [send],
  );

  return (
    <div>
      <nav aria-label="Pages">
        <button type="button" data-testid="tab-issues" onClick={() => send({ type: "tab.issues" })}>
          {count === undefined ? "Issues" : `Issues (${count})`}
        </button>
        <button type="button" data-testid="tab-help" onClick={() => send({ type: "tab.help" })}>
          Help
        </button>
        <button type="button" data-testid="tab-settings" onClick={() => send({ type: "tab.settings" })}>
          Settings
        </button>
      </nav>

      {snap.matches("issues") && <IssuesPage nav={nav} />}
      {snap.matches("help") && <HelpPage seed={snap.context.helpSeed} />}
      {snap.matches("settings") && <SettingsPage />}
    </div>
  );
}
