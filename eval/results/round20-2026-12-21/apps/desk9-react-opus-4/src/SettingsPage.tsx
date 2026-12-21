import { useState } from "react";
import * as api from "./api.js";
import type { Settings } from "./api.js";
import { errorMessage, tick, useFetch } from "./useFetch";

const MAX_NAME = 20;
const loadSettings = () => api.loadSettings();

type PendingSave = { seq: number; settings: Settings };

function nameError(name: string): string | null {
  if (name.trim().length === 0) return "Display name is required";
  if (name.length > MAX_NAME) return `Display name must be at most ${MAX_NAME} characters, not ${name.length}`;
  return null;
}

const line = (s: Settings) => `${s.name} · ${s.theme} · ${s.density}`;

export default function SettingsPage() {
  const load = useFetch(loadSettings, "settings");
  const [userDraft, setUserDraft] = useState<Settings | null>(null);
  const [confirmed, setConfirmed] = useState<{ seq: number; settings: Settings } | null>(null);
  const [pending, setPending] = useState<PendingSave[]>([]);
  const [saveError, setSaveError] = useState<string | null>(null);

  if (load.state.status !== "ok") {
    return (
      <div className="settings">
        {load.state.status === "error" ? (
          <div data-testid="load" className="error">
            Could not load settings: {load.state.error}{" "}
            <button type="button" data-testid="retry-load" onClick={load.reload}>
              retry
            </button>
          </div>
        ) : (
          <div data-testid="load" className="muted">
            Loading settings…
          </div>
        )}
      </div>
    );
  }

  const loaded = load.state.data;
  const draft = userDraft ?? loaded;
  const saved = confirmed?.settings ?? loaded;
  const latestPending = pending.length ? pending[pending.length - 1] : null;
  const error = nameError(draft.name);

  const edit = (patch: Partial<Settings>) => setUserDraft(d => ({ ...(d ?? loaded), ...patch }));

  function save() {
    if (nameError(draft.name)) return;
    const settings = { ...draft };
    const op: PendingSave = { seq: tick(), settings };
    setSaveError(null);
    setPending(ps => [...ps, op]);
    api.saveSettings(settings).then(
      answer => {
        setPending(ps => ps.filter(p => p.seq !== op.seq));
        setConfirmed(c => (c && c.seq > op.seq ? c : { seq: op.seq, settings: answer }));
      },
      (e: unknown) => {
        setPending(ps => ps.filter(p => p.seq !== op.seq));
        setSaveError(errorMessage(e));
      },
    );
  }

  return (
    <div className="settings">
      <p data-testid="saved">
        {latestPending ? `Saved: ${line(latestPending.settings)} (saving…)` : `Saved: ${line(saved)}`}
      </p>
      <form
        onSubmit={e => {
          e.preventDefault();
          save();
        }}
      >
        <label>
          Display name{" "}
          <input
            data-testid="name"
            value={draft.name}
            aria-invalid={error !== null}
            onChange={e => edit({ name: e.target.value })}
          />
        </label>{" "}
        <span data-testid="name-count">
          {draft.name.length}/{MAX_NAME}
        </span>
        {error !== null && (
          <p className="error" data-testid="name-error">
            {error}
          </p>
        )}
        <div>
          <button
            type="button"
            data-testid="theme-light"
            aria-pressed={draft.theme === "light"}
            onClick={() => edit({ theme: "light" })}
          >
            light
          </button>
          <button
            type="button"
            data-testid="theme-dark"
            aria-pressed={draft.theme === "dark"}
            onClick={() => edit({ theme: "dark" })}
          >
            dark
          </button>
          <button
            type="button"
            data-testid="density-toggle"
            onClick={() => edit({ density: draft.density === "comfortable" ? "compact" : "comfortable" })}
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
        {saveError !== null && (
          <p className="error" data-testid="save-error">
            Save failed: {saveError}
          </p>
        )}
      </form>
    </div>
  );
}
