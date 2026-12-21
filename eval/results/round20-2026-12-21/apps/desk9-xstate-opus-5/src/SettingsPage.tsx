import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import type { Settings } from "./api.js";
import { NAME_MAX, nameError, settingsMachine } from "./machines/settings";

const line = (s: Settings) => `${s.name} · ${s.theme} · ${s.density}`;

export function SettingsPage({ actor }: { actor: ActorRefFrom<typeof settingsMachine> }) {
  const snapshot = useSelector(actor, s => s);
  const { context } = snapshot;

  if (!snapshot.matches("ready") || context.saved === null || context.draft === null) {
    return (
      <section className="settings">
        <div data-testid="load">
          {snapshot.matches("loadFailed") ? (
            <>
              <p role="alert">Could not load settings: {context.loadError}</p>
              <button type="button" data-testid="retry-load" onClick={() => actor.send({ type: "load.retry" })}>
                retry
              </button>
            </>
          ) : (
            <p>Loading settings…</p>
          )}
        </div>
      </section>
    );
  }

  const { draft, saved, saves } = context;
  const saving = saves.length > 0 ? saves[saves.length - 1].settings : null;
  const error = nameError(draft.name);

  return (
    <section className="settings">
      <p data-testid="saved">
        {saving ? `Saved: ${line(saving)} (saving…)` : `Saved: ${line(saved)}`}
      </p>
      {context.saveError !== null && (
        <p data-testid="save-error" role="alert">
          Save failed: {context.saveError}
        </p>
      )}

      <label className="field">
        Display name{" "}
        <input
          data-testid="name"
          value={draft.name}
          aria-invalid={error !== null}
          onChange={e => actor.send({ type: "name.change", value: e.target.value })}
        />
      </label>
      <span data-testid="name-count">
        {draft.name.length}/{NAME_MAX}
      </span>
      {error !== null && (
        <p data-testid="name-error" role="alert">
          {error}
        </p>
      )}

      <div className="choices">
        <button
          type="button"
          data-testid="theme-light"
          aria-pressed={draft.theme === "light"}
          onClick={() => actor.send({ type: "theme.set", theme: "light" })}
        >
          light
        </button>
        <button
          type="button"
          data-testid="theme-dark"
          aria-pressed={draft.theme === "dark"}
          onClick={() => actor.send({ type: "theme.set", theme: "dark" })}
        >
          dark
        </button>
        <button type="button" data-testid="density-toggle" onClick={() => actor.send({ type: "density.toggle" })}>
          {draft.density}
        </button>
      </div>
      <p data-testid="preview">
        Preview: {draft.theme} / {draft.density}
      </p>

      <button type="button" data-testid="save" onClick={() => actor.send({ type: "save" })}>
        save
      </button>
    </section>
  );
}
