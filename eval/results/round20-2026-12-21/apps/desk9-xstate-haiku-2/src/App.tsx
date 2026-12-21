import { useActorRef, useSelector } from '@xstate/react';
import { deskMachine } from './deskMachine';
import { HelpPage } from './HelpPage';
import { IssuesPage } from './IssuesPage';
import { SettingsPage } from './SettingsPage';

export default function App() {
  const desk = useActorRef(deskMachine);
  const page = useSelector(desk, (s) => s.value);
  const openCount = useSelector(desk, (s) => s.context.openCount);
  const helpSeed = useSelector(desk, (s) => s.context.helpSeed);

  return (
    <div className="desk">
      <nav className="tabs">
        <button type="button" data-testid="tab-issues" onClick={() => desk.send({ type: 'GO_ISSUES' })}>
          {openCount === undefined ? 'Issues' : `Issues (${openCount})`}
        </button>
        <button type="button" data-testid="tab-help" onClick={() => desk.send({ type: 'GO_HELP' })}>
          Help
        </button>
        <button type="button" data-testid="tab-settings" onClick={() => desk.send({ type: 'GO_SETTINGS' })}>
          Settings
        </button>
      </nav>
      <main>
        {page === 'issues' && <IssuesPage toDesk={desk.send} />}
        {page === 'help' && <HelpPage seed={helpSeed} />}
        {page === 'settings' && <SettingsPage />}
      </main>
    </div>
  );
}
