import { useRef, useState } from "react";
import { loadSettings, saveSettings, type Settings } from "./api.js";
import { message, tick } from "./clock";
import { useAsync } from "./useAsync";

const MAX_NAME = 20;

export default function SettingsPage() {
  const [loaded, retry] = useAsync(loadSettings);
  if (loaded.status !== "ok")
    return (
      <section className="settings">
        <div data-testid="load" aria-busy={loaded.status === "loading"}>
          {loaded.status === "loading" ? (
            <p>Loading settings…</p>
          ) : (
            <>
              <p className="error">Could not load settings: {loaded.error}</p>
              <button type="button" data-testid="retry-load" onClick={retry}>
                retry
              </button>
            </>
          )}
        </div>
      </section>
    );
  return <SettingsForm initial={loaded.data} />;
}

const line = (s: Settings) => `Saved: ${s.name} · ${s.theme} · ${s.density}`;

function nameError(name: string): string | null {
  if (name.trim() === "") return "Display name is required";
  if (name.length > MAX_NAME)
    return `Display name must be at most ${MAX_NAME} characters, not ${name.length}`;
  return null;
}

function SettingsForm({ initial }: { initial: Settings }) {
  const [draft, setDraft] = useState<Settings>(initial);
  const [saved, setSaved] = useState<{ at: number; s: Settings }>({ at: 0, s: initial });
  const [saving, setSaving] = useState<{ key: number; s: Settings }[]>([]);
  const latest = useRef(0);
  const [saveError, setSaveError] = useState<string | null>(null);

  const error = nameError(draft.name);

  const save = () => {
    if (error !== null) return;
    const key = tick();
    const s = { ...draft };
    latest.current = key;
    setSaveError(null);
    setSaving(p => [...p, { key, s }]);
    saveSettings(s).then(
      answer => {
        setSaving(p => p.filter(x => x.key !== key));
        setSaved(cur => (cur.at > key ? cur : { at: key, s: answer ?? s }));
      },
      (e: unknown) => {
        setSaving(p => p.filter(x => x.key !== key));
        if (latest.current === key) setSaveError(message(e));
      },
    );
  };

  const inFlight = saving.length > 0 ? saving[saving.length - 1] : null;

  return (
    <section className="settings">
      <p data-testid="saved" aria-live="polite">
        {inFlight ? `${line(inFlight.s)} (saving…)` : line(saved.s)}
      </p>
      <form
        onSubmit={e => {
          e.preventDefault();
          save();
        }}
      >
        <label className="field">
          Display name{" "}
          <input
            data-testid="name"
            value={draft.name}
            aria-invalid={error !== null}
            onChange={e => setDraft(d => ({ ...d, name: e.target.value }))}
          />
        </label>{" "}
        <span data-testid="name-count">
          {draft.name.length}/{MAX_NAME}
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
            onClick={() => setDraft(d => ({ ...d, theme: "light" }))}
          >
            light
          </button>{" "}
          <button
            type="button"
            data-testid="theme-dark"
            aria-pressed={draft.theme === "dark"}
            onClick={() => setDraft(d => ({ ...d, theme: "dark" }))}
          >
            dark
          </button>{" "}
          <button
            type="button"
            data-testid="density-toggle"
            onClick={() =>
              setDraft(d => ({
                ...d,
                density: d.density === "comfortable" ? "compact" : "comfortable",
              }))
            }
          >
            density: {draft.density}
          </button>
        </div>
        <p data-testid="preview">
          Preview: {draft.theme} / {draft.density}
        </p>
        <button type="submit" data-testid="save">
          save
        </button>
      </form>
      {saveError !== null && (
        <p data-testid="save-error" role="alert" className="error">
          Save failed: {saveError}
        </p>
      )}
    </section>
  );
}
