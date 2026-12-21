import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import type { Settings } from "../api.js";
import { MAX_NAME, nameError, savedLine, settingsMachine } from "../machines/settings";

type SettingsActor = ActorRefFrom<typeof settingsMachine>;

const describe = (s: Settings) => `${s.name} · ${s.theme} · ${s.density}`;

export function SettingsPage({ actor }: { actor: SettingsActor }) {
  const snapshot = useSelector(actor, (s) => s);
  const ctx = snapshot.context;
  const send = actor.send;

  if (snapshot.matches("loading")) {
    return (
      <div className="settings-page">
        <p className="muted" data-testid="load">
          Loading settings…
        </p>
      </div>
    );
  }
  if (snapshot.matches("failed")) {
    return (
      <div className="settings-page">
        <div data-testid="load" role="alert">
          <p className="error">Could not load settings: {ctx.loadError}</p>
          <button data-testid="retry-load" onClick={() => send({ type: "load.retry" })}>
            retry
          </button>
        </div>
      </div>
    );
  }

  const line = savedLine(ctx);
  const draft = ctx.draft;
  const error = nameError(draft.name);

  return (
    <div className="settings-page">
      {line && (
        <p data-testid="saved" aria-live="polite">
          Saved: {describe(line.values)}
          {line.saving ? " (saving…)" : ""}
        </p>
      )}
      <form
        className="settings-form"
        onSubmit={(e) => {
          e.preventDefault();
          send({ type: "save" });
        }}
      >
        <div className="field">
          <label htmlFor="settings-name">Display name</label>
          <input
            id="settings-name"
            data-testid="name"
            value={draft.name}
            aria-invalid={error !== null}
            onChange={(e) => send({ type: "name.change", value: e.target.value })}
          />
          <span className="muted" data-testid="name-count">
            {draft.name.length}/{MAX_NAME}
          </span>
          {error !== null && (
            <p className="error" data-testid="name-error">
              {error}
            </p>
          )}
        </div>
        <div className="field" role="group" aria-label="Theme">
          <span>Theme</span>
          <button
            type="button"
            data-testid="theme-light"
            aria-pressed={draft.theme === "light"}
            onClick={() => send({ type: "theme.set", theme: "light" })}
          >
            light
          </button>
          <button
            type="button"
            data-testid="theme-dark"
            aria-pressed={draft.theme === "dark"}
            onClick={() => send({ type: "theme.set", theme: "dark" })}
          >
            dark
          </button>
        </div>
        <div className="field">
          <span>Density</span>
          <button type="button" data-testid="density-toggle" onClick={() => send({ type: "density.toggle" })}>
            {draft.density}
          </button>
        </div>
        <p data-testid="preview">
          Preview: {draft.theme} / {draft.density}
        </p>
        <button type="submit" data-testid="save">
          save
        </button>
        {ctx.saveError !== null && (
          <p className="error" role="alert" data-testid="save-error">
            {ctx.saveError}
          </p>
        )}
      </form>
    </div>
  );
}
