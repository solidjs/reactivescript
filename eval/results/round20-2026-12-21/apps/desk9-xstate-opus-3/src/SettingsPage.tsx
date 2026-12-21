import type { FormEvent } from "react";
import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import { NAME_MAX, nameError, settingsMachine, shownSaved } from "./settingsMachine";

export function SettingsPage({ actor }: { actor: ActorRefFrom<typeof settingsMachine> }) {
  const snapshot = useSelector(actor, s => s);
  const { context } = snapshot;
  const send = actor.send;

  if (snapshot.matches("loading"))
    return (
      <div className="settings">
        <p data-testid="load" aria-busy="true">
          Loading settings…
        </p>
      </div>
    );

  if (snapshot.matches("failed"))
    return (
      <div className="settings">
        <div data-testid="load" role="alert">
          <p>Could not load settings: {context.loadError}</p>
          <button type="button" data-testid="retry-load" onClick={() => send({ type: "load.retry" })}>
            retry
          </button>
        </div>
      </div>
    );

  const saved = shownSaved(context);
  const { draft } = context;
  const error = nameError(draft.name);
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    send({ type: "save" });
  };

  return (
    <div className="settings">
      {saved && (
        <p data-testid="saved" aria-live="polite">
          Saved: {saved.settings.name} · {saved.settings.theme} · {saved.settings.density}
          {saved.saving ? " (saving…)" : ""}
        </p>
      )}
      <form onSubmit={onSubmit}>
        <label>
          Display name{" "}
          <input
            data-testid="name"
            value={draft.name}
            aria-invalid={error !== null}
            onChange={e => send({ type: "name.change", value: e.target.value })}
          />
        </label>{" "}
        <span data-testid="name-count">
          {draft.name.length}/{NAME_MAX}
        </span>
        {error !== null && (
          <p data-testid="name-error" role="alert">
            {error}
          </p>
        )}
        <div role="group" aria-label="Theme">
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
        <button type="button" data-testid="density-toggle" onClick={() => send({ type: "density.toggle" })}>
          density: {draft.density}
        </button>
        <p data-testid="preview">
          Preview: {draft.theme} / {draft.density}
        </p>
        <button type="submit" data-testid="save">
          save
        </button>
        {context.saveError !== null && (
          <p data-testid="save-error" role="alert">
            Save failed: {context.saveError}
          </p>
        )}
      </form>
    </div>
  );
}
