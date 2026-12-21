import { useActorRef, useSelector } from '@xstate/react';
import { MAX_NAME, nameError, settingsMachine } from '../machines/settings';

export function SettingsPage() {
  const actor = useActorRef(settingsMachine);
  const state = useSelector(actor, (s) => s);
  const c = state.context;
  const send = actor.send;

  const loading = state.matches('loading');
  const loadFailed = state.matches('loadFailed');
  const ready = state.matches('ready') && c.saved !== undefined;
  const saving = state.matches({ ready: 'saving' });
  const shown = c.pending ?? c.saved;
  const invalid = nameError(c.draft.name);

  return (
    <main>
      <section data-testid="load">
        {loading && 'Loading settings…'}
        {loadFailed && (
          <>
            {`Could not load settings: ${c.loadError}`}
            <button data-testid="retry-load" onClick={() => send({ type: 'RETRY' })}>
              retry
            </button>
          </>
        )}
      </section>

      {ready && shown && (
        <>
          <p data-testid="saved">
            {`Saved: ${shown.name} · ${shown.theme} · ${shown.density}${saving ? ' (saving…)' : ''}`}
          </p>
          {c.saveError !== undefined && <p data-testid="save-error">{`Save failed: ${c.saveError}`}</p>}

          <div>
            <label>
              Display name{' '}
              <input
                data-testid="name"
                value={c.draft.name}
                onChange={(e) => send({ type: 'SET_NAME', value: e.target.value })}
              />
            </label>
            <span data-testid="name-count">{`${c.draft.name.length}/${MAX_NAME}`}</span>
            {invalid !== undefined && <p data-testid="name-error">{invalid}</p>}
          </div>

          <div>
            <button
              data-testid="theme-light"
              aria-pressed={c.draft.theme === 'light'}
              onClick={() => send({ type: 'SET_THEME', theme: 'light' })}
            >
              light
            </button>
            <button
              data-testid="theme-dark"
              aria-pressed={c.draft.theme === 'dark'}
              onClick={() => send({ type: 'SET_THEME', theme: 'dark' })}
            >
              dark
            </button>
            <button data-testid="density-toggle" onClick={() => send({ type: 'TOGGLE_DENSITY' })}>
              density
            </button>
          </div>

          <p data-testid="preview">{`Preview: ${c.draft.theme} / ${c.draft.density}`}</p>

          <button data-testid="save" onClick={() => send({ type: 'SAVE' })}>
            save
          </button>
        </>
      )}
    </main>
  );
}
