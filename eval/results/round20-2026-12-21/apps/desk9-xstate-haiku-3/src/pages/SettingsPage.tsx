import { useMachine } from "@xstate/react";
import { NAME_MAX, nameProblem, settingsMachine } from "../machines/settingsMachine";

export function SettingsPage() {
  const [snap, send] = useMachine(settingsMachine);
  const c = snap.context;
  const draft = c.draft;
  const problem = draft ? nameProblem(draft.name) : null;

  return (
    <div>
      <div data-testid="load">
        {snap.matches("loading") && <p>Loading settings…</p>}
        {snap.matches("failed") && (
          <>
            <p>{`Could not load settings: ${c.loadError}`}</p>
            <button type="button" data-testid="retry-load" onClick={() => send({ type: "load.retry" })}>
              retry
            </button>
          </>
        )}
      </div>

      {c.saved && (
        <p data-testid="saved">
          {c.pending
            ? `Saved: ${c.pending.name} · ${c.pending.theme} · ${c.pending.density} (saving…)`
            : `Saved: ${c.saved.name} · ${c.saved.theme} · ${c.saved.density}`}
        </p>
      )}

      {draft && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send({ type: "save" });
          }}
        >
          <label>
            Display name{" "}
            <input
              data-testid="name"
              value={draft.name}
              onChange={(e) => send({ type: "name.set", value: e.target.value })}
            />
          </label>
          <span data-testid="name-count">{`${draft.name.length}/${NAME_MAX}`}</span>
          {problem && <p data-testid="name-error">{problem}</p>}

          <div role="group" aria-label="Theme">
            <button
              type="button"
              data-testid="theme-light"
              aria-pressed={draft.theme === "light"}
              onClick={() => send({ type: "theme.set", theme: "light" })}
            >
              Light
            </button>
            <button
              type="button"
              data-testid="theme-dark"
              aria-pressed={draft.theme === "dark"}
              onClick={() => send({ type: "theme.set", theme: "dark" })}
            >
              Dark
            </button>
          </div>

          <button type="button" data-testid="density-toggle" onClick={() => send({ type: "density.toggle" })}>
            {`Density: ${draft.density}`}
          </button>

          <p data-testid="preview">{`Preview: ${draft.theme} / ${draft.density}`}</p>

          <button type="submit" data-testid="save">
            Save
          </button>
          {c.saveError && <p data-testid="save-error">{`Save failed: ${c.saveError}`}</p>}
        </form>
      )}
    </div>
  );
}
