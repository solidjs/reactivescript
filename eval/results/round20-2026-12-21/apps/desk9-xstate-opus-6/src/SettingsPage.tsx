import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import { NAME_MAX, nameError, shownSettings, type settingsMachine } from "./settingsMachine";

export function SettingsPage({ actor }: { actor: ActorRefFrom<typeof settingsMachine> }) {
  const state = useSelector(actor, s => s);
  const { context } = state;
  const send = actor.send;

  if (state.matches("loading")) {
    return (
      <section className="settings">
        <p data-testid="load" className="muted">
          Loading settings…
        </p>
      </section>
    );
  }
  if (state.matches("failed")) {
    return (
      <section className="settings">
        <p data-testid="load" className="error">
          Could not load settings: {context.loadError}
          <button type="button" data-testid="retry-load" onClick={() => send({ type: "load.retry" })}>
            retry
          </button>
        </p>
      </section>
    );
  }

  const { draft } = context;
  const error = nameError(draft.name);
  const shown = shownSettings(context);

  return (
    <section className="settings">
      {shown.settings && (
        <p data-testid="saved">
          Saved: {shown.settings.name} · {shown.settings.theme} · {shown.settings.density}
          {shown.saving ? " (saving…)" : ""}
        </p>
      )}
      <form
        onSubmit={e => {
          e.preventDefault();
          send({ type: "save" });
        }}
      >
        <label>
          Display name{" "}
          <input
            data-testid="name"
            value={draft.name}
            aria-invalid={error !== null}
            onChange={e => send({ type: "draft.name", value: e.target.value })}
          />
        </label>{" "}
        <span data-testid="name-count">
          {draft.name.length}/{NAME_MAX}
        </span>
        {error !== null && (
          <p data-testid="name-error" className="error">
            {error}
          </p>
        )}
        <div role="group" aria-label="Theme">
          <button
            type="button"
            data-testid="theme-light"
            aria-pressed={draft.theme === "light"}
            onClick={() => send({ type: "draft.theme", theme: "light" })}
          >
            light
          </button>
          <button
            type="button"
            data-testid="theme-dark"
            aria-pressed={draft.theme === "dark"}
            onClick={() => send({ type: "draft.theme", theme: "dark" })}
          >
            dark
          </button>
          <button type="button" data-testid="density-toggle" onClick={() => send({ type: "draft.toggleDensity" })}>
            density: {draft.density}
          </button>
        </div>
        <p data-testid="preview">
          Preview: {draft.theme} / {draft.density}
        </p>
        <button type="submit" data-testid="save">
          save
        </button>
        {context.saveError !== null && (
          <p data-testid="save-error" className="error" role="alert">
            {context.saveError}
          </p>
        )}
      </form>
    </section>
  );
}
