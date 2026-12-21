import { useCallback } from 'react';
import { useActorRef, useSelector } from '@xstate/react';
import { deskMachine } from './machines/desk';
import { IssuesPage } from './pages/IssuesPage';
import { HelpPage } from './pages/HelpPage';
import { SettingsPage } from './pages/SettingsPage';

export default function App() {
  const desk = useActorRef(deskMachine);
  const page = useSelector(desk, (s) => (s.matches('help') ? 'help' : s.matches('settings') ? 'settings' : 'issues'));
  const openCount = useSelector(desk, (s) => s.context.openCount);
  const helpRequest = useSelector(desk, (s) => s.context.helpRequest);

  const reportCount = useCallback((count: number) => desk.send({ type: 'openCount', count }), [desk]);
  const openHelp = useCallback(
    (query: string, hitId: number) => desk.send({ type: 'OPEN_HELP', query, hitId }),
    [desk],
  );

  return (
    <div>
      <nav>
        <button data-testid="tab-issues" aria-current={page === 'issues'} onClick={() => desk.send({ type: 'GO_ISSUES' })}>
          {openCount === undefined ? 'Issues' : `Issues (${openCount})`}
        </button>
        <button data-testid="tab-help" aria-current={page === 'help'} onClick={() => desk.send({ type: 'GO_HELP' })}>
          Help
        </button>
        <button
          data-testid="tab-settings"
          aria-current={page === 'settings'}
          onClick={() => desk.send({ type: 'GO_SETTINGS' })}
        >
          Settings
        </button>
      </nav>

      {page === 'issues' && <IssuesPage onOpenCount={reportCount} onOpenHelp={openHelp} />}
      {page === 'help' && <HelpPage request={helpRequest} />}
      {page === 'settings' && <SettingsPage />}
    </div>
  );
}
