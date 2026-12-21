import { useEffect, useRef, useState } from "react";
import { loadSettings, saveSettings, type Settings } from "../api";
import { errorMessage, fail, ok, type Loaded } from "../util";

const MAX_NAME = 20;

const describe = (s: Settings) => `${s.name} · ${s.theme} · ${s.density}`;

export function SettingsPage() {
  const [attempt, setAttempt] = useState(0);
  const [loadRes, setLoadRes] = useState<{ attempt: number; result: Loaded<Settings> } | null>(null);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [saved, setSaved] = useState<Settings | null>(null);
  const [saving, setSaving] = useState<Settings | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    let live = true;
    loadSettings().then(
      s => {
        if (!live) return;
        setLoadRes({ attempt, result: ok(s) });
        setDraft(s);
        setSaved(s);
      },
      e => {
        if (live) setLoadRes({ attempt, result: fail(errorMessage(e)) });
      },
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  const load = loadRes !== null && loadRes.attempt === attempt ? loadRes.result : null;
  const nameRequired = draft !== null && draft.name.trim() === "";
  const nameTooLong = draft !== null && draft.name.length > MAX_NAME;
  const invalid = nameRequired || nameTooLong;

  function save() {
    if (draft === null || invalid) return;
    const mine = ++seq.current;
    const values = draft;
    setSaving(values);
    setSaveError(null);
    saveSettings(values).then(
      s => {
        if (mine !== seq.current) return;
        setSaved(s);
        setSaving(null);
      },
      e => {
        if (mine !== seq.current) return;
        setSaving(null);
        setSaveError(errorMessage(e));
      },
    );
  }

  return (
    <section className="settings">
      {load === null && <p data-testid="load">Loading settings…</p>}
      {load !== null && !load.ok && (
        <p data-testid="load">{`Could not load settings: ${load.error}`}</p>
      )}
      {load !== null && !load.ok && (
        <button type="button" data-testid="retry-load" onClick={() => setAttempt(a => a + 1)}>
          retry
        </button>
      )}

      {saved !== null && (
        <p data-testid="saved">
          {saving !== null ? `Saved: ${describe(saving)} (saving…)` : `Saved: ${describe(saved)}`}
        </p>
      )}

      {draft !== null && (
        <form onSubmit={e => e.preventDefault()}>
          <label>
            Display name
            <input
              data-testid="name"
              value={draft.name}
              onChange={e => {
                const name = e.target.value;
                setDraft(d => (d === null ? d : { ...d, name }));
              }}
            />
          </label>
          <span data-testid="name-count">{`${draft.name.length}/${MAX_NAME}`}</span>
          {nameRequired && <p data-testid="name-error">Display name is required</p>}
          {nameTooLong && (
            <p data-testid="name-error">
              {`Display name must be at most ${MAX_NAME} characters, not ${draft.name.length}`}
            </p>
          )}

          <div role="group" aria-label="Theme">
            <button
              type="button"
              data-testid="theme-light"
              aria-pressed={draft.theme === "light"}
              onClick={() => setDraft(d => (d === null ? d : { ...d, theme: "light" }))}
            >
              Light
            </button>
            <button
              type="button"
              data-testid="theme-dark"
              aria-pressed={draft.theme === "dark"}
              onClick={() => setDraft(d => (d === null ? d : { ...d, theme: "dark" }))}
            >
              Dark
            </button>
          </div>

          <button
            type="button"
            data-testid="density-toggle"
            onClick={() =>
              setDraft(d => (d === null ? d : { ...d, density: d.density === "compact" ? "comfortable" : "compact" }))
            }
          >
            Density
          </button>

          <p data-testid="preview">{`Preview: ${draft.theme} / ${draft.density}`}</p>

          <button type="button" data-testid="save" onClick={save}>
            Save
          </button>
          {saveError !== null && <p role="alert" data-testid="save-error">{`Save failed: ${saveError}`}</p>}
        </form>
      )}
    </section>
  );
}
