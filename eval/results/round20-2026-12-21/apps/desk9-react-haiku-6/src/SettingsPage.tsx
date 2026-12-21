import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { loadSettings, saveSettings } from "./api.js";
import type { Settings } from "./api.js";
import { messageOf } from "./util";

const NAME_LIMIT = 20;

function nameProblem(name: string): string | null {
  if (name.trim() === "") return "Display name is required";
  if (name.length > NAME_LIMIT) {
    return `Display name must be at most ${NAME_LIMIT} characters, not ${name.length}`;
  }
  return null;
}

function describe(s: Settings): string {
  return `${s.name} · ${s.theme} · ${s.density}`;
}

export function SettingsPage() {
  const settings = useQuery({ queryKey: ["settings"], queryFn: loadSettings });

  return (
    <section data-testid="settings" aria-label="Settings">
      {settings.isPending && <p data-testid="load">Loading settings…</p>}
      {settings.isError && (
        <div>
          <p data-testid="load">{`Could not load settings: ${messageOf(settings.error)}`}</p>
          <button type="button" data-testid="retry-load" onClick={() => void settings.refetch()}>
            retry
          </button>
        </div>
      )}
      {settings.isSuccess && <SettingsForm initial={settings.data} />}
    </section>
  );
}

/** Mounted once the settings have loaded: the draft starts from them and then belongs to the user. */
function SettingsForm({ initial }: { initial: Settings }) {
  const [draft, setDraft] = useState<Settings>(initial);
  const [saved, setSaved] = useState<Settings>(initial);
  const [saving, setSaving] = useState<Settings | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const problem = nameProblem(draft.name);

  function save() {
    if (problem !== null) return;
    setSaveError(null);
    setSaving(draft);
    saveSettings(draft).then(
      answer => {
        setSaved(answer);
        setSaving(null);
      },
      (failure: unknown) => {
        setSaving(null);
        setSaveError(`Save failed: ${messageOf(failure)}`);
      },
    );
  }

  return (
    <>
      <p data-testid="saved">
        {saving ? `Saved: ${describe(saving)} (saving…)` : `Saved: ${describe(saved)}`}
      </p>

      <label>
        Display name
        <input
          data-testid="name"
          value={draft.name}
          onChange={e => {
            const name = e.target.value;
            setDraft(d => ({ ...d, name }));
          }}
        />
      </label>
      <span data-testid="name-count">{`${draft.name.length}/${NAME_LIMIT}`}</span>
      {problem !== null && <p data-testid="name-error">{problem}</p>}

      <div role="group" aria-label="Theme">
        <button
          type="button"
          data-testid="theme-light"
          aria-pressed={draft.theme === "light"}
          onClick={() => setDraft(d => ({ ...d, theme: "light" }))}
        >
          Light
        </button>
        <button
          type="button"
          data-testid="theme-dark"
          aria-pressed={draft.theme === "dark"}
          onClick={() => setDraft(d => ({ ...d, theme: "dark" }))}
        >
          Dark
        </button>
      </div>

      <button
        type="button"
        data-testid="density-toggle"
        onClick={() =>
          setDraft(d => ({ ...d, density: d.density === "compact" ? "comfortable" : "compact" }))
        }
      >
        {`Density: ${draft.density}`}
      </button>

      <p data-testid="preview">{`Preview: ${draft.theme} / ${draft.density}`}</p>

      <button type="button" data-testid="save" onClick={save}>
        Save
      </button>
      {saveError !== null && <p data-testid="save-error">{saveError}</p>}
    </>
  );
}
