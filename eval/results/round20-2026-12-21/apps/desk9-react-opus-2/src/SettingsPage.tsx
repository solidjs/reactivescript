import { useEffect, useState } from "react";
import { loadSettings, saveSettings, type Settings } from "./api";
import { errorMessage, nextSeq } from "./util";

const MAX_NAME = 20;

type LoadState = { req: number; ok: true } | { req: number; ok: false; message: string };
type Saved = { seq: number; settings: Settings };

const nameLength = (name: string) => Array.from(name).length;

function nameError(name: string): string | null {
  if (name.trim() === "") return "Display name is required";
  const n = nameLength(name);
  if (n > MAX_NAME) return `Display name must be at most ${MAX_NAME} characters, not ${n}`;
  return null;
}

const savedLine = (s: Settings) => `Saved: ${s.name} · ${s.theme} · ${s.density}`;

export default function SettingsPage() {
  const [loadReq, setLoadReq] = useState(() => nextSeq());
  const [load, setLoad] = useState<LoadState | null>(null);
  const [confirmed, setConfirmed] = useState<Saved | null>(null);
  const [pending, setPending] = useState<Saved[]>([]);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Settings | null>(null);

  useEffect(() => {
    let live = true;
    loadSettings().then(
      s => {
        if (!live) return;
        setLoad({ req: loadReq, ok: true });
        setConfirmed({ seq: loadReq, settings: s });
        setDraft(s);
      },
      (e: unknown) => { if (live) setLoad({ req: loadReq, ok: false, message: errorMessage(e) }); },
    );
    return () => { live = false; };
  }, [loadReq]);

  const loading = !load || load.req !== loadReq;

  if (loading || !load.ok || !draft || !confirmed) {
    return (
      <section className="page settings">
        <div data-testid="load">
          {loading || !load ? (
            <p>Loading settings…</p>
          ) : !load.ok ? (
            <>
              <p className="error">Could not load settings: {load.message}</p>
              <button data-testid="retry-load" onClick={() => setLoadReq(nextSeq())}>retry</button>
            </>
          ) : null}
        </div>
      </section>
    );
  }

  const error = nameError(draft.name);
  const latest = pending.length ? pending[pending.length - 1] : null;

  const save = () => {
    if (nameError(draft.name) !== null) return;
    const seq = nextSeq();
    const values = draft;
    setSaveError(null);
    setPending(p => [...p, { seq, settings: values }]);
    saveSettings(values).then(
      saved => {
        setConfirmed(c => (c && c.seq > seq ? c : { seq, settings: saved }));
        setPending(p => p.filter(x => x.seq !== seq));
      },
      (e: unknown) => {
        setPending(p => p.filter(x => x.seq !== seq));
        setSaveError(errorMessage(e));
      },
    );
  };

  return (
    <section className="page settings">
      <p data-testid="saved">
        {latest ? `${savedLine(latest.settings)} (saving…)` : savedLine(confirmed.settings)}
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
            onChange={e => setDraft({ ...draft, name: e.target.value })}
          />
        </label>{" "}
        <span data-testid="name-count">{nameLength(draft.name)}/{MAX_NAME}</span>
        {error !== null && <p data-testid="name-error" className="error" role="alert">{error}</p>}
        <div>
          Theme:{" "}
          <button type="button" data-testid="theme-light" aria-pressed={draft.theme === "light"} onClick={() => setDraft({ ...draft, theme: "light" })}>
            light
          </button>{" "}
          <button type="button" data-testid="theme-dark" aria-pressed={draft.theme === "dark"} onClick={() => setDraft({ ...draft, theme: "dark" })}>
            dark
          </button>
        </div>
        <div>
          Density:{" "}
          <button
            type="button"
            data-testid="density-toggle"
            onClick={() => setDraft({ ...draft, density: draft.density === "compact" ? "comfortable" : "compact" })}
          >
            {draft.density}
          </button>
        </div>
        <p data-testid="preview">Preview: {draft.theme} / {draft.density}</p>
        <button type="submit" data-testid="save">save</button>
        {saveError !== null && <p data-testid="save-error" className="error" role="alert">Save failed: {saveError}</p>}
      </form>
    </section>
  );
}
