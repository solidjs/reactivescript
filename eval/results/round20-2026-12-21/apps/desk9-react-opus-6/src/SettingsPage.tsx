import { useEffect, useRef, useState } from "react";
import * as api from "./api.js";
import type { Settings } from "./api.js";
import { errorMessage, nextSeq } from "./shared";

const MAX_NAME = 20;

type LoadState = { status: "loading" } | { status: "error"; message: string } | { status: "ok" };

function nameError(name: string): string | null {
  if (name.trim().length === 0) return "Display name is required";
  if (name.length > MAX_NAME) return `Display name must be at most ${MAX_NAME} characters, not ${name.length}`;
  return null;
}

const line = (s: Settings) => `Saved: ${s.name} · ${s.theme} · ${s.density}`;

export function SettingsPage() {
  const [load, setLoad] = useState<LoadState>({ status: "loading" });
  /** what the server holds, with the sequence number of the request that produced it */
  const [saved, setSaved] = useState<{ value: Settings; seq: number } | null>(null);
  const [pending, setPending] = useState<{ value: Settings; seq: number } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Settings | null>(null);

  const loadReq = useRef(0);
  const saveReq = useRef(0);

  useEffect(() => {
    loadReq.current += 1;
    const req = loadReq.current;
    let alive = true;
    const seq = nextSeq();
    api.loadSettings().then(
      s => {
        if (!alive || loadReq.current !== req) return;
        setSaved({ value: s, seq });
        setDraft(s);
        setLoad({ status: "ok" });
      },
      (e: unknown) => {
        if (!alive || loadReq.current !== req) return;
        setLoad({ status: "error", message: errorMessage(e) });
      },
    );
    return () => {
      alive = false;
    };
  }, []);

  const retryLoad = () => {
    loadReq.current += 1;
    const req = loadReq.current;
    const seq = nextSeq();
    setLoad({ status: "loading" });
    api.loadSettings().then(
      s => {
        if (loadReq.current !== req) return;
        setSaved({ value: s, seq });
        setDraft(s);
        setLoad({ status: "ok" });
      },
      (e: unknown) => {
        if (loadReq.current !== req) return;
        setLoad({ status: "error", message: errorMessage(e) });
      },
    );
  };

  const save = () => {
    if (!draft || nameError(draft.name)) return;
    const value = { ...draft };
    const seq = nextSeq();
    saveReq.current = seq;
    setPending({ value, seq });
    setSaveError(null);
    api.saveSettings(value).then(
      answer => {
        setSaved(s => (!s || seq > s.seq ? { value: answer, seq } : s));
        setPending(p => (p && p.seq === seq ? null : p));
      },
      (e: unknown) => {
        if (saveReq.current !== seq) return;
        setPending(null);
        setSaveError(errorMessage(e));
      },
    );
  };

  if (load.status !== "ok" || !draft || !saved) {
    return (
      <div data-testid="load" aria-live="polite">
        {load.status === "error" ? (
          <>
            <p className="error">{`Could not load settings: ${load.message}`}</p>
            <button type="button" data-testid="retry-load" onClick={retryLoad}>
              retry
            </button>
          </>
        ) : (
          <p>Loading settings…</p>
        )}
      </div>
    );
  }

  const error = nameError(draft.name);

  return (
    <div>
      <p data-testid="saved" aria-live="polite">
        {pending ? `${line(pending.value)} (saving…)` : line(saved.value)}
      </p>
      {saveError !== null && (
        <p className="error" data-testid="save-error" role="alert">
          {`Save failed: ${saveError}`}
        </p>
      )}
      <form
        onSubmit={e => {
          e.preventDefault();
          save();
        }}
      >
        <div className="toolbar">
          <label>
            Display name{" "}
            <input
              data-testid="name"
              value={draft.name}
              aria-invalid={error !== null}
              onChange={e => setDraft({ ...draft, name: e.target.value })}
            />
          </label>
          <span data-testid="name-count">{`${draft.name.length}/${MAX_NAME}`}</span>
        </div>
        {error !== null && (
          <p className="error" data-testid="name-error">
            {error}
          </p>
        )}
        <div className="toolbar">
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
          <button
            type="button"
            data-testid="density-toggle"
            onClick={() =>
              setDraft({ ...draft, density: draft.density === "comfortable" ? "compact" : "comfortable" })
            }
          >
            {`Density: ${draft.density}`}
          </button>
        </div>
        <p data-testid="preview">{`Preview: ${draft.theme} / ${draft.density}`}</p>
        <button type="submit" data-testid="save">
          Save
        </button>
      </form>
    </div>
  );
}
