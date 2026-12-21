import { useActorRef, useSelector } from '@xstate/react';
import HelpPage from './components/HelpPage';
import IssuesPage from './components/IssuesPage';
import SettingsPage from './components/SettingsPage';
import { appMachine } from './machines/app';

export default function App() {
  const app = useActorRef(appMachine);
  const snap = useSelector(app, (s) => s);
  const { openCount, helpSeed } = snap.context;

  return (
    <main>
      <nav role="tablist" aria-label="Pages">
        <button
          type="button"
          role="tab"
          data-testid="tab-issues"
          aria-selected={snap.matches('issues')}
          onClick={() => app.send({ type: 'SHOW_ISSUES' })}
        >
          {openCount === undefined ? 'Issues' : `Issues (${openCount})`}
        </button>
        <button
          type="button"
          role="tab"
          data-testid="tab-help"
          aria-selected={snap.matches('help')}
          onClick={() => app.send({ type: 'SHOW_HELP' })}
        >
          Help
        </button>
        <button
          type="button"
          role="tab"
          data-testid="tab-settings"
          aria-selected={snap.matches('settings')}
          onClick={() => app.send({ type: 'SHOW_SETTINGS' })}
        >
          Settings
        </button>
      </nav>

      {snap.matches('issues') ? <IssuesPage app={app} /> : null}
      {snap.matches('help') ? <HelpPage seed={helpSeed} /> : null}
      {snap.matches('settings') ? <SettingsPage /> : null}
    </main>
  );
}
