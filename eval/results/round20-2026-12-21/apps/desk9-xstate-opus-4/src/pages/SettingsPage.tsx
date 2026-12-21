import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import type { Settings } from "../api.js";
import { NAME_MAX, nameError, settingsMachine } from "../machines/settings";

const line = (s: Settings) => `${s.name} · ${s.theme} · ${s.density}`;

export function SettingsPage({ actor }: { actor: ActorRefFrom<typeof settingsMachine> }) {
  const snap = useSelector(actor, s => s);
  const c = snap.context;
  const send = actor.send;

  if (snap.matches("loading")) {
    return (
      <div className="panel">
        <p data-testid="load" className="muted">Loading settings…</p>
      </div>
    );
  }
  if (snap.matches("failed")) {
    return (
      <div className="panel">
        <div data-testid="load">
          <p className="error">Could not load settings: {c.loadError}</p>
          <button type="button" data-testid="retry-load" onClick={() => send({ type: "retry" })}>
            retry
          </button>
        </div>
      </div>
    );
  }

  const pending = c.saves.at(-1);
  const error = nameError(c.draft.name);
  return (
    <div className="panel">
      <p data-testid="saved">
        {pending ? `Saved: ${line(pending.settings)} (saving…)` : c.saved ? `Saved: ${line(c.saved)}` : ""}
      </p>
      {c.saveError !== null && (
        <p className="error" role="alert" data-testid="save-error">
          Save failed: {c.saveError}
        </p>
      )}
      <form
        className="form"
        onSubmit={e => {
          e.preventDefault();
          send({ type: "save" });
        }}
      >
        <label>
          Display name{" "}
          <input
            data-testid="name"
            value={c.draft.name}
            aria-invalid={error !== null}
            onChange={e => send({ type: "name.change", value: e.target.value })}
          />{" "}
          <span data-testid="name-count" className="muted">
            {c.draft.name.length}/{NAME_MAX}
          </span>
        </label>
        {error !== null && (
          <p className="error" data-testid="name-error">
            {error}
          </p>
        )}
        <div role="group" aria-label="Theme">
          <button type="button" data-testid="theme-light" aria-pressed={c.draft.theme === "light"} onClick={() => send({ type: "theme.set", value: "light" })}>
            light
          </button>{" "}
          <button type="button" data-testid="theme-dark" aria-pressed={c.draft.theme === "dark"} onClick={() => send({ type: "theme.set", value: "dark" })}>
            dark
          </button>
        </div>
        <div>
          <button type="button" data-testid="density-toggle" onClick={() => send({ type: "density.toggle" })}>
            density: {c.draft.density}
          </button>
        </div>
        <p data-testid="preview">
          Preview: {c.draft.theme} / {c.draft.density}
        </p>
        <div>
          <button type="submit" data-testid="save">
            save
          </button>
        </div>
      </form>
    </div>
  );
}
