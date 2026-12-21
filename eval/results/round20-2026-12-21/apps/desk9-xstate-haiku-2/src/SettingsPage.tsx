import { useActorRef, useSelector } from '@xstate/react';
import { nameError, NAME_MAX, settingsMachine } from './settingsMachine';

export function SettingsPage() {
  const settings = useActorRef(settingsMachine);
  const phase = useSelector(settings, (s) =>
    s.matches('loading') ? 'loading' : s.matches('loadFailed') ? 'loadFailed' : 'editing',
  );
  const ctx = useSelector(settings, (s) => s.context);
  const { saved, draft, pending, loadError, saveError } = ctx;

  if (phase === 'loading') {
    return (
      <section className="settings">
        <p data-testid="load">Loading settings…</p>
      </section>
    );
  }

  if (phase === 'loadFailed') {
    return (
      <section className="settings">
        <p data-testid="load">{`Could not load settings: ${loadError}`}</p>
        <button type="button" data-testid="retry-load" onClick={() => settings.send({ type: 'RETRY_LOAD' })}>
          retry
        </button>
      </section>
    );
  }

  if (!saved || !draft) return null;

  const shown = pending ?? saved;
  const savedLine = `Saved: ${shown.name} · ${shown.theme} · ${shown.density}${pending ? ' (saving…)' : ''}`;
  const error = nameError(draft.name);

  return (
    <section className="settings">
      <p data-testid="saved">{savedLine}</p>

      <label>
        Display name{' '}
        <input
          data-testid="name"
          value={draft.name}
          onChange={(e) => settings.send({ type: 'NAME', value: e.target.value })}
        />
      </label>
      <span data-testid="name-count">{`${draft.name.length}/${NAME_MAX}`}</span>
      {error && <p data-testid="name-error">{error}</p>}

      <div className="actions">
        <button type="button" data-testid="theme-light" onClick={() => settings.send({ type: 'THEME', theme: 'light' })}>
          light
        </button>
        <button type="button" data-testid="theme-dark" onClick={() => settings.send({ type: 'THEME', theme: 'dark' })}>
          dark
        </button>
        <button type="button" data-testid="density-toggle" onClick={() => settings.send({ type: 'DENSITY_TOGGLE' })}>
          density
        </button>
      </div>

      <p data-testid="preview">{`Preview: ${draft.theme} / ${draft.density}`}</p>

      <button type="button" data-testid="save" onClick={() => settings.send({ type: 'SAVE' })}>
        save
      </button>
      {saveError && <p data-testid="save-error">{`Save failed: ${saveError}`}</p>}
    </section>
  );
}
