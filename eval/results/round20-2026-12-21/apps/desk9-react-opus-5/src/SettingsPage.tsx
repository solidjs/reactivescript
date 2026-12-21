import { useEffect, useRef, useState } from "react";
import * as api from "./api";
import type { Settings } from "./api";
import { errorMessage, nextTick } from "./util";

const MAX_NAME = 20;

type Load = { attempt: number; status: "ok" } | { attempt: number; status: "error"; error: string };
type Saving = { seq: number; settings: Settings };

const line = (s: Settings) => `${s.name} · ${s.theme} · ${s.density}`;

export default function SettingsPage() {
  const [attempt, setAttempt] = useState(0);
  const [load, setLoad] = useState<Load | null>(null);
  const [saved, setSaved] = useState<{ seq: number; settings: Settings } | null>(null);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [saving, setSaving] = useState<Saving[]>([]);
  const [saveError, setSaveError] = useState<string | null>(null);
  const latestSave = useRef(0);

  useEffect(() => {
    let live = true;
    const seq = nextTick();
    api.loadSettings().then(
      settings => {
        if (!live) return;
        setLoad({ attempt, status: "ok" });
        setSaved(s => (s && s.seq > seq ? s : { seq, settings }));
        setDraft(d => d ?? settings);
      },
      (e: unknown) => {
        if (live) setLoad({ attempt, status: "error", error: errorMessage(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  if (!saved || !draft) {
    const current = load && load.attempt === attempt ? load : null;
    return (
      <section className="settings">
        <div data-testid="load">
          {current?.status === "error" ? (
            <>
              <p className="error">Could not load settings: {current.error}</p>
              <button data-testid="retry-load" onClick={() => setAttempt(n => n + 1)}>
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

  const nameError =
    draft.name.length === 0
      ? "Display name is required"
      : draft.name.length > MAX_NAME
        ? `Display name must be at most ${MAX_NAME} characters, not ${draft.name.length}`
        : null;

  const save = () => {
    if (nameError !== null) return;
    const settings = draft;
    const seq = nextTick();
    latestSave.current = seq;
    setSaveError(null);
    setSaving(list => [...list, { seq, settings }]);
    api.saveSettings(settings).then(
      answer => {
        setSaving(list => list.filter(s => s.seq !== seq));
        setSaved(s => (s && s.seq > seq ? s : { seq, settings: answer }));
      },
      (e: unknown) => {
        setSaving(list => list.filter(s => s.seq !== seq));
        // Only the latest save reports its failure: a newer one supersedes it.
        if (latestSave.current === seq) setSaveError(errorMessage(e));
      },
    );
  };

  const latest = saving.length > 0 ? saving[saving.length - 1] : null;

  return (
    <section className="settings">
      <p data-testid="saved">
        Saved: {latest ? `${line(latest.settings)} (saving…)` : line(saved.settings)}
      </p>
      {saveError !== null && (
        <p className="error" data-testid="save-error" role="alert">
          Save failed: {saveError}
        </p>
      )}
      <form
        onSubmit={e => {
          e.preventDefault();
          save();
        }}
      >
        <label>
          Display name{" "}
          <input data-testid="name" value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} />
        </label>{" "}
        <span data-testid="name-count">
          {draft.name.length}/{MAX_NAME}
        </span>
        {nameError !== null && (
          <p className="error" data-testid="name-error">
            {nameError}
          </p>
        )}
        <div role="group" aria-label="Theme">
          <button type="button" data-testid="theme-light" aria-pressed={draft.theme === "light"} onClick={() => setDraft({ ...draft, theme: "light" })}>
            light
          </button>
          <button type="button" data-testid="theme-dark" aria-pressed={draft.theme === "dark"} onClick={() => setDraft({ ...draft, theme: "dark" })}>
            dark
          </button>
        </div>
        <button
          type="button"
          data-testid="density-toggle"
          onClick={() => setDraft({ ...draft, density: draft.density === "compact" ? "comfortable" : "compact" })}
        >
          density: {draft.density}
        </button>
        <p data-testid="preview">
          Preview: {draft.theme} / {draft.density}
        </p>
        <button type="submit" data-testid="save">
          save
        </button>
      </form>
    </section>
  );
}
