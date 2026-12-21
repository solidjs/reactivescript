import { useActorRef, useSelector } from "@xstate/react";
import { deskMachine } from "./machines/desk";
import { openCountMachine } from "./machines/openCount";
import { HelpPage } from "./pages/HelpPage";
import { IssuesPage } from "./pages/IssuesPage";
import { SettingsPage } from "./pages/SettingsPage";

export default function App() {
  const desk = useActorRef(deskMachine);
  const counter = useActorRef(openCountMachine);
  const page = useSelector(desk, (s) => s.value);
  const seed = useSelector(desk, (s) => s.context.helpSeed);
  const count = useSelector(counter, (s) => s.context.count);

  return (
    <div className="app">
      <nav aria-label="Pages">
        <button
          type="button"
          data-testid="tab-issues"
          aria-current={page === "issues" ? "page" : undefined}
          onClick={() => desk.send({ type: "GO", page: "issues" })}
        >
          {count === null ? "Issues" : `Issues (${count})`}
        </button>
        <button
          type="button"
          data-testid="tab-help"
          aria-current={page === "help" ? "page" : undefined}
          onClick={() => desk.send({ type: "GO", page: "help" })}
        >
          Help
        </button>
        <button
          type="button"
          data-testid="tab-settings"
          aria-current={page === "settings" ? "page" : undefined}
          onClick={() => desk.send({ type: "GO", page: "settings" })}
        >
          Settings
        </button>
      </nav>

      <main>
        {page === "issues" && <IssuesPage desk={desk} counter={counter} />}
        {page === "help" && <HelpPage seed={seed} />}
        {page === "settings" && <SettingsPage />}
      </main>
    </div>
  );
}
