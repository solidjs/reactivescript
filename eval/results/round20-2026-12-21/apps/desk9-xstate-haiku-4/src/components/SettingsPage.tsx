import { useActorRef, useSelector } from '@xstate/react';
import { NAME_LIMIT, nameError, settingsMachine } from '../machines/settings';

export default function SettingsPage() {
  const actor = useActorRef(settingsMachine);
  const snap = useSelector(actor, (s) => s);
  const ctx = snap.context;
  const ready = snap.matches('ready');
  const saving = snap.matches({ ready: 'saving' });
  const error = nameError(ctx.draft.name);

  return (
    <section aria-label="Settings">
      <div data-testid="load">
        {snap.matches('loading') ? 'Loading settings…' : null}
        {snap.matches('failed') ? (
          <>
            <span>{ctx.loadError}</span>
            <button type="button" data-testid="retry-load" onClick={() => actor.send({ type: 'RETRY_LOAD' })}>
              retry
            </button>
          </>
        ) : null}
      </div>

      {ready && ctx.saved ? (
        <p data-testid="saved">
          {`Saved: ${saving ? ctx.pending.name : ctx.saved.name} · ${saving ? ctx.pending.theme : ctx.saved.theme} · ${saving ? ctx.pending.density : ctx.saved.density}`}
          {saving ? ' (saving…)' : ''}
        </p>
      ) : null}

      {ready ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            actor.send({ type: 'SAVE' });
          }}
        >
          <label>
            Display name{' '}
            <input
              data-testid="name"
              value={ctx.draft.name}
              onChange={(e) => actor.send({ type: 'SET_NAME', name: e.target.value })}
            />
          </label>
          <span data-testid="name-count">{`${ctx.draft.name.length}/${NAME_LIMIT}`}</span>
          {error ? <p data-testid="name-error">{error}</p> : null}

          <div>
            <button
              type="button"
              data-testid="theme-light"
              aria-pressed={ctx.draft.theme === 'light'}
              onClick={() => actor.send({ type: 'SET_THEME', theme: 'light' })}
            >
              Light
            </button>
            <button
              type="button"
              data-testid="theme-dark"
              aria-pressed={ctx.draft.theme === 'dark'}
              onClick={() => actor.send({ type: 'SET_THEME', theme: 'dark' })}
            >
              Dark
            </button>
            <button type="button" data-testid="density-toggle" onClick={() => actor.send({ type: 'TOGGLE_DENSITY' })}>
              Density
            </button>
          </div>

          <p data-testid="preview">{`Preview: ${ctx.draft.theme} / ${ctx.draft.density}`}</p>

          <button type="submit" data-testid="save">
            Save
          </button>
          {ctx.saveError ? <p data-testid="save-error">{ctx.saveError}</p> : null}
        </form>
      ) : null}
    </section>
  );
}
