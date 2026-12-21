import { useMachine } from "@xstate/react";
import { nameError, NAME_MAX, settingsMachine } from "../machines/settings";

export function SettingsPage() {
  const [state, send] = useMachine(settingsMachine);
  const { saved, draft, pending, loadError, saveError } = state.context;
  const shown = pending ?? saved;
  const error = draft ? nameError(draft.name) : null;

  return (
    <div className="settings">
      {state.matches("loading") && <p data-testid="load">Loading settings…</p>}
      {state.matches("loadFailed") && (
        <>
          <p data-testid="load">{`Could not load settings: ${loadError}`}</p>
          <button type="button" data-testid="retry-load" onClick={() => send({ type: "RETRY_LOAD" })}>
            retry
          </button>
        </>
      )}

      {state.matches("loaded") && draft && shown && (
        <>
          <p data-testid="saved">
            {`Saved: ${shown.name} · ${shown.theme} · ${shown.density}${pending ? " (saving…)" : ""}`}
          </p>

          <label>
            Display name
            <input
              data-testid="name"
              value={draft.name}
              onChange={(e) => send({ type: "SET_NAME", name: e.target.value })}
            />
          </label>
          <span data-testid="name-count">{`${draft.name.length}/${NAME_MAX}`}</span>
          {error && <p data-testid="name-error">{error}</p>}

          <div role="group" aria-label="Theme">
            <button
              type="button"
              data-testid="theme-light"
              aria-pressed={draft.theme === "light"}
              onClick={() => send({ type: "SET_THEME", theme: "light" })}
            >
              light
            </button>
            <button
              type="button"
              data-testid="theme-dark"
              aria-pressed={draft.theme === "dark"}
              onClick={() => send({ type: "SET_THEME", theme: "dark" })}
            >
              dark
            </button>
          </div>

          <button type="button" data-testid="density-toggle" onClick={() => send({ type: "TOGGLE_DENSITY" })}>
            {`density: ${draft.density}`}
          </button>

          <p data-testid="preview">{`Preview: ${draft.theme} / ${draft.density}`}</p>

          <button type="button" data-testid="save" onClick={() => send({ type: "SAVE" })}>
            save
          </button>
          {saveError && <p data-testid="save-error">{`Save failed: ${saveError}`}</p>}
        </>
      )}
    </div>
  );
}
