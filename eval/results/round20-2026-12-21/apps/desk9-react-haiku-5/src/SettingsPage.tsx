import { useEffect, useState } from "react";
import { loadSettings, saveSettings, type Density, type Settings, type Theme } from "./api.js";
import { errorMessage } from "./errors";

const MAX_NAME = 20;

type Loaded = { attempt: number; ok: true; settings: Settings } | { attempt: number; ok: false; message: string };

const fmt = (s: Settings) => `${s.name} · ${s.theme} · ${s.density}`;

export function SettingsPage() {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [saved, setSaved] = useState<Settings | null>(null);
  const [saving, setSaving] = useState<Settings | null>(null);
  const [saveErr, setSaveErr] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    loadSettings().then(
      settings => {
        if (!active) return;
        setLoaded({ attempt, ok: true, settings });
        setSaved(settings);
      },
      e => {
        if (active) setLoaded({ attempt, ok: false, message: errorMessage(e) });
      },
    );
    return () => {
      active = false;
    };
  }, [attempt]);

  const cur = loaded !== null && loaded.attempt === attempt ? loaded : null;

  const savedLine =
    saving !== null ? `Saved: ${fmt(saving)} (saving…)` : saved !== null ? `Saved: ${fmt(saved)}` : null;

  const save = async (draft: Settings) => {
    setSaveErr(null);
    setSaving(draft);
    try {
      setSaved(await saveSettings(draft));
    } catch (e) {
      setSaveErr(`Save failed: ${errorMessage(e)}`);
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="settings">
      <p data-testid="load">
        {cur === null && "Loading settings…"}
        {cur !== null && !cur.ok && (
          <>
            {`Could not load settings: ${cur.message}`}{" "}
            <button data-testid="retry-load" onClick={() => setAttempt(a => a + 1)}>
              retry
            </button>
          </>
        )}
      </p>

      {savedLine !== null && <p data-testid="saved">{savedLine}</p>}

      {cur !== null && cur.ok && <Editor key={attempt} initial={cur.settings} saveErr={saveErr} onSave={save} />}
    </div>
  );
}

// The draft belongs to the user once the settings have loaded; saving never changes it.
function Editor({
  initial,
  saveErr,
  onSave,
}: {
  initial: Settings;
  saveErr: string | null;
  onSave: (s: Settings) => Promise<void>;
}) {
  const [name, setName] = useState(initial.name);
  const [theme, setTheme] = useState<Theme>(initial.theme);
  const [density, setDensity] = useState<Density>(initial.density);

  const nameError =
    name.trim() === ""
      ? "Display name is required"
      : name.length > MAX_NAME
        ? `Display name must be at most ${MAX_NAME} characters, not ${name.length}`
        : null;

  const draft: Settings = { name, theme, density };

  return (
    <section aria-label="Settings form">
      <label>
        Display name{" "}
        <input
          data-testid="name"
          value={name}
          aria-invalid={nameError !== null}
          onChange={e => setName(e.target.value)}
        />
      </label>
      <span data-testid="name-count">{`${name.length}/${MAX_NAME}`}</span>
      {nameError !== null && (
        <p role="alert" data-testid="name-error">
          {nameError}
        </p>
      )}

      <div>
        <span>Theme </span>
        <button data-testid="theme-light" aria-pressed={theme === "light"} onClick={() => setTheme("light")}>
          light
        </button>
        <button data-testid="theme-dark" aria-pressed={theme === "dark"} onClick={() => setTheme("dark")}>
          dark
        </button>
      </div>

      <button
        data-testid="density-toggle"
        onClick={() => setDensity(d => (d === "comfortable" ? "compact" : "comfortable"))}
      >
        {`Density: ${density}`}
      </button>

      <p data-testid="preview">{`Preview: ${theme} / ${density}`}</p>

      <button
        data-testid="save"
        onClick={() => {
          if (nameError === null) void onSave(draft);
        }}
      >
        save
      </button>
      {saveErr !== null && (
        <p role="alert" data-testid="save-error">
          {saveErr}
        </p>
      )}
    </section>
  );
}
