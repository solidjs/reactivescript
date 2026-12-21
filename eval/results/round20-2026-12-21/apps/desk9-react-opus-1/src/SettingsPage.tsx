import { useState } from "react";
import * as api from "./api.js";
import type { Settings } from "./api.js";
import { errMsg, nextTick, useAsync } from "./async";

const MAX_NAME = 20;
const load = () => api.loadSettings();

const line = (s: Settings) => `Saved: ${s.name} · ${s.theme} · ${s.density}`;

function nameError(name: string): string | null {
  if (name.trim() === "") return "Display name is required";
  if (name.length > MAX_NAME) return `Display name must be at most ${MAX_NAME} characters, not ${name.length}`;
  return null;
}

export function SettingsPage() {
  const [nonce, setNonce] = useState(0);
  const loaded = useAsync(load, nonce);

  if (loaded === null || loaded.status === "loading") {
    return (
      <div className="settings">
        <p data-testid="load">Loading settings…</p>
      </div>
    );
  }
  if (loaded.status === "error") {
    return (
      <div className="settings">
        <div data-testid="load" className="error">
          Could not load settings: {loaded.error}{" "}
          <button data-testid="retry-load" onClick={() => setNonce(n => n + 1)}>
            retry
          </button>
        </div>
      </div>
    );
  }
  return <SettingsForm initial={loaded.data} />;
}

function SettingsForm({ initial }: { initial: Settings }) {
  const [draft, setDraft] = useState<Settings>(initial);
  const [confirmed, setConfirmed] = useState<{ s: Settings; seq: number }>({ s: initial, seq: 0 });
  const [pending, setPending] = useState<{ seq: number; s: Settings }[]>([]);
  const [lastStarted, setLastStarted] = useState(0);
  const [saveError, setSaveError] = useState<{ seq: number; msg: string } | null>(null);

  const error = nameError(draft.name);

  const save = () => {
    if (error !== null) return;
    const s = { ...draft };
    const seq = nextTick();
    setLastStarted(seq);
    setSaveError(null);
    setPending(p => [...p, { seq, s }]);
    api.saveSettings(s).then(
      saved => {
        setConfirmed(c => (seq > c.seq ? { s: saved, seq } : c));
        setPending(p => p.filter(x => x.seq !== seq));
      },
      (e: unknown) => {
        setPending(p => p.filter(x => x.seq !== seq));
        setSaveError({ seq, msg: errMsg(e) });
      },
    );
  };

  const latestPending = pending.length > 0 ? pending[pending.length - 1] : null;
  const showError = saveError !== null && saveError.seq === lastStarted ? saveError.msg : null;

  return (
    <div className="settings">
      <p data-testid="saved">
        {latestPending !== null ? `${line(latestPending.s)} (saving…)` : line(confirmed.s)}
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
            onChange={e => {
              const name = e.target.value;
              setDraft(d => ({ ...d, name }));
            }}
          />
        </label>{" "}
        <span data-testid="name-count">{`${draft.name.length}/${MAX_NAME}`}</span>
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
              setDraft(d => ({ ...d, density: d.density === "comfortable" ? "compact" : "comfortable" }))
            }
          >
            density: {draft.density}
          </button>
        </div>
        <p data-testid="preview">{`Preview: ${draft.theme} / ${draft.density}`}</p>
        <button data-testid="save" type="submit">
          save
        </button>
        {showError !== null && (
          <p data-testid="save-error" className="error" role="alert">
            {`Save failed: ${showError}`}
          </p>
        )}
      </form>
    </div>
  );
}
