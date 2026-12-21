import { useMachine } from "@xstate/react";
import type { Settings } from "../api.js";
import { NAME_LIMIT, settingsMachine } from "../machines/settings.js";

const line = (s: Settings) => `${s.name} · ${s.theme} · ${s.density}`;

export function SettingsPage() {
  const [snap, send] = useMachine(settingsMachine);
  const c = snap.context;
  const draft = c.draft;
  const nameProblem =
    draft === null
      ? null
      : draft.name.trim() === ""
        ? "Display name is required"
        : draft.name.length > NAME_LIMIT
          ? `Display name must be at most ${NAME_LIMIT} characters, not ${draft.name.length}`
          : null;

  return (
    <section>
      <div data-testid="load">
        {snap.matches("loading") && <p>Loading settings…</p>}
        {snap.matches("loadFailed") && (
          <>
            <p>{`Could not load settings: ${c.loadError ?? ""}`}</p>
            <button type="button" data-testid="retry-load" onClick={() => send({ type: "RETRY_LOAD" })}>
              retry
            </button>
          </>
        )}
      </div>

      {c.saved && (
        <p data-testid="saved">
          {`Saved: ${line(snap.matches({ editing: "saving" }) ? c.pending : c.saved)}`}
          {snap.matches({ editing: "saving" }) ? " (saving…)" : ""}
        </p>
      )}

      {draft && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send({ type: "SAVE" });
          }}
        >
          <label>
            Display name{" "}
            <input
              data-testid="name"
              value={draft.name}
              onChange={(e) => send({ type: "SET_NAME", value: e.target.value })}
            />
          </label>
          <span data-testid="name-count">{`${draft.name.length}/${NAME_LIMIT}`}</span>
          {nameProblem && <p data-testid="name-error">{nameProblem}</p>}

          <div>
            <button type="button" data-testid="theme-light" onClick={() => send({ type: "SET_THEME", theme: "light" })}>
              light
            </button>
            <button type="button" data-testid="theme-dark" onClick={() => send({ type: "SET_THEME", theme: "dark" })}>
              dark
            </button>
            <button type="button" data-testid="density-toggle" onClick={() => send({ type: "TOGGLE_DENSITY" })}>
              {`density: ${draft.density}`}
            </button>
          </div>

          <p data-testid="preview">{`Preview: ${draft.theme} / ${draft.density}`}</p>

          <button type="submit" data-testid="save">
            save
          </button>
          {c.saveError && <p data-testid="save-error">{`Save failed: ${c.saveError}`}</p>}
        </form>
      )}
    </section>
  );
}
