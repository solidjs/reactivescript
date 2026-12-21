import { useEffect, useRef, useState } from "react";
import { loadSettings, saveSettings, type Settings } from "./api.js";
import { messageOf, type Load } from "./util";

const NAME_MAX = 20;

function nameError(name: string): string | null {
  if (name.trim() === "") return "Display name is required";
  if (name.length > NAME_MAX) {
    return `Display name must be at most ${NAME_MAX} characters, not ${name.length}`;
  }
  return null;
}

export function SettingsPage() {
  const [load, setLoad] = useState<Load<Settings>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    loadSettings().then(
      value => {
        if (live) setLoad({ status: "ok", value });
      },
      e => {
        if (live) setLoad({ status: "error", message: messageOf(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  function retry() {
    setLoad({ status: "loading" });
    setAttempt(a => a + 1);
  }

  return (
    <div>
      <div data-testid="load">
        {load.status === "loading" && "Loading settings…"}
        {load.status === "error" && `Could not load settings: ${load.message}`}
      </div>
      {load.status === "error" && (
        <button type="button" data-testid="retry-load" onClick={retry}>
          retry
        </button>
      )}
      {load.status === "ok" && <SettingsForm initial={load.value} />}
    </div>
  );
}

function SettingsForm({ initial }: { initial: Settings }) {
  const [saved, setSaved] = useState<Settings>(initial);
  const [inFlight, setInFlight] = useState<Settings | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Settings>(initial);
  const latestSave = useRef(0);

  const invalid = nameError(draft.name);
  const shown = inFlight ?? saved;

  function save() {
    if (nameError(draft.name) !== null) return;
    const values: Settings = { name: draft.name, theme: draft.theme, density: draft.density };
    latestSave.current += 1;
    const seq = latestSave.current;
    setSaveError(null);
    setInFlight(values);
    saveSettings(values).then(
      answer => {
        if (seq !== latestSave.current) return;
        setSaved(answer);
        setInFlight(null);
      },
      e => {
        if (seq !== latestSave.current) return;
        setInFlight(null);
        setSaveError(`Save failed: ${messageOf(e)}`);
      },
    );
  }

  return (
    <div>
      <p data-testid="saved">
        {`Saved: ${shown.name} · ${shown.theme} · ${shown.density}${inFlight ? " (saving…)" : ""}`}
      </p>
      {saveError !== null && <p data-testid="save-error">{saveError}</p>}

      <label>
        Display name{" "}
        <input
          data-testid="name"
          value={draft.name}
          onChange={e => setDraft({ ...draft, name: e.target.value })}
        />
      </label>
      <span data-testid="name-count">{`${draft.name.length}/${NAME_MAX}`}</span>
      {invalid !== null && <p data-testid="name-error">{invalid}</p>}

      <div>
        <button
          type="button"
          data-testid="theme-light"
          aria-pressed={draft.theme === "light"}
          onClick={() => setDraft({ ...draft, theme: "light" })}
        >
          Light
        </button>
        <button
          type="button"
          data-testid="theme-dark"
          aria-pressed={draft.theme === "dark"}
          onClick={() => setDraft({ ...draft, theme: "dark" })}
        >
          Dark
        </button>
      </div>

      <button
        type="button"
        data-testid="density-toggle"
        onClick={() =>
          setDraft({
            ...draft,
            density: draft.density === "comfortable" ? "compact" : "comfortable",
          })
        }
      >
        Density
      </button>

      <p data-testid="preview">{`Preview: ${draft.theme} / ${draft.density}`}</p>

      <button type="button" data-testid="save" onClick={save}>
        Save
      </button>
    </div>
  );
}
