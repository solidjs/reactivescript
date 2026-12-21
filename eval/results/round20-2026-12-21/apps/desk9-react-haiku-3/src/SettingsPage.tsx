import { useEffect, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { loadSettings, saveSettings } from "./api";
import type { Settings } from "./api";
import { errorMessage } from "./util";

type LoadState = { status: "loading" } | { status: "ok" } | { status: "error"; error: string };

const MAX_NAME = 20;

function nameError(name: string): string | null {
  if (name.trim() === "") return "Display name is required";
  if (name.length > MAX_NAME) return `Display name must be at most ${MAX_NAME} characters, not ${name.length}`;
  return null;
}

function loadInto(
  setLoad: Dispatch<SetStateAction<LoadState>>,
  setSaved: Dispatch<SetStateAction<Settings | null>>,
  setDraft: Dispatch<SetStateAction<Settings | null>>,
): void {
  loadSettings().then(
    (s) => {
      setSaved(s);
      setDraft({ ...s });
      setLoad({ status: "ok" });
    },
    (e: unknown) => setLoad({ status: "error", error: errorMessage(e) }),
  );
}

export default function SettingsPage() {
  const [load, setLoad] = useState<LoadState>({ status: "loading" });
  const [saved, setSaved] = useState<Settings | null>(null);
  const [saving, setSaving] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    loadInto(setLoad, setSaved, setDraft);
  }, []);

  function retryLoad() {
    setLoad({ status: "loading" });
    loadInto(setLoad, setSaved, setDraft);
  }

  function update(patch: Partial<Settings>) {
    setDraft((d) => (d === null ? d : { ...d, ...patch }));
  }

  function save() {
    if (draft === null || nameError(draft.name) !== null) return;
    const toSave: Settings = { ...draft };
    setSaveError(null);
    setSaving(toSave);
    saveSettings(toSave).then(
      (s) => {
        setSaved(s);
        setSaving(null);
      },
      (e: unknown) => {
        setSaving(null);
        setSaveError(`Save failed: ${errorMessage(e)}`);
      },
    );
  }

  const err = draft === null ? null : nameError(draft.name);
  const shown = saving ?? saved;

  return (
    <div>
      <div data-testid="load" role="status">
        {load.status === "loading" && "Loading settings…"}
        {load.status === "error" && `Could not load settings: ${load.error}`}
      </div>
      {load.status === "error" && (
        <button type="button" data-testid="retry-load" onClick={retryLoad}>
          retry
        </button>
      )}

      {saved !== null && shown !== null && (
        <p data-testid="saved">
          {`Saved: ${shown.name} · ${shown.theme} · ${shown.density}${saving !== null ? " (saving…)" : ""}`}
        </p>
      )}

      {draft !== null && (
        <div>
          <label>
            Display name <input data-testid="name" value={draft.name} onChange={(e) => update({ name: e.target.value })} />
          </label>
          <p data-testid="name-count">{`${draft.name.length}/${MAX_NAME}`}</p>
          {err !== null && <p data-testid="name-error" role="alert">{err}</p>}

          <div role="group" aria-label="Theme">
            <button
              type="button"
              data-testid="theme-light"
              aria-pressed={draft.theme === "light"}
              onClick={() => update({ theme: "light" })}
            >
              light
            </button>
            <button
              type="button"
              data-testid="theme-dark"
              aria-pressed={draft.theme === "dark"}
              onClick={() => update({ theme: "dark" })}
            >
              dark
            </button>
          </div>

          <button
            type="button"
            data-testid="density-toggle"
            onClick={() => update({ density: draft.density === "compact" ? "comfortable" : "compact" })}
          >
            {`Density: ${draft.density}`}
          </button>

          <p data-testid="preview">{`Preview: ${draft.theme} / ${draft.density}`}</p>

          <button type="button" data-testid="save" disabled={err !== null} onClick={save}>
            save
          </button>
          {saveError !== null && <p data-testid="save-error" role="alert">{saveError}</p>}
        </div>
      )}
    </div>
  );
}
