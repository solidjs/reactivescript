import { useEffect, type Dispatch } from "react";
import { loadSettings, saveSettings, type Settings } from "./api";
import { messageOf, nextToken, type Action, type SettingsState } from "./state";

interface Props {
  state: SettingsState;
  dispatch: Dispatch<Action>;
}

const NAME_MAX = 20;

export function SettingsPage({ state: st, dispatch }: Props) {
  const loadToken = st.loadToken;
  useEffect(() => {
    loadSettings().then(
      settings => dispatch({ type: "settingsLoadOk", token: loadToken, settings }),
      e => dispatch({ type: "settingsLoadErr", token: loadToken, message: messageOf(e) }),
    );
  }, [loadToken, dispatch]);

  const d = st.draft;
  const shown = st.pending ?? st.saved;

  let nameError: string | null = null;
  if (d !== null) {
    if (d.name.trim() === "") nameError = "Display name is required";
    else if (d.name.length > NAME_MAX) {
      nameError = `Display name must be at most ${NAME_MAX} characters, not ${d.name.length}`;
    }
  }

  function patch(p: Partial<Settings>) {
    dispatch({ type: "draft", patch: p });
  }

  function save() {
    if (d === null || nameError !== null) return;
    const token = nextToken();
    const snapshot: Settings = { ...d };
    dispatch({ type: "saveStart", token, snapshot });
    saveSettings({ ...snapshot }).then(
      settings => dispatch({ type: "saveOk", token, settings }),
      e => dispatch({ type: "saveErr", token, message: messageOf(e) }),
    );
  }

  function retryLoad() {
    dispatch({ type: "settingsRetry", token: nextToken() });
  }

  return (
    <section>
      <p data-testid="load">
        {st.load.s === "loading" && "Loading settings…"}
        {st.load.s === "error" && `Could not load settings: ${st.load.message}`}
      </p>
      {st.load.s === "error" && (
        <button type="button" data-testid="retry-load" onClick={retryLoad}>
          retry
        </button>
      )}

      {shown !== null && (
        <p data-testid="saved">
          {`Saved: ${shown.name} · ${shown.theme} · ${shown.density}${st.pending !== null ? " (saving…)" : ""}`}
        </p>
      )}

      {d !== null && (
        <div>
          <label>
            Display name{" "}
            <input data-testid="name" value={d.name} onChange={e => patch({ name: e.target.value })} />
          </label>
          <span data-testid="name-count">{`${d.name.length}/${NAME_MAX}`}</span>
          {nameError !== null && <p data-testid="name-error">{nameError}</p>}

          <div role="group" aria-label="Theme">
            <button
              type="button"
              data-testid="theme-light"
              aria-pressed={d.theme === "light"}
              onClick={() => patch({ theme: "light" })}
            >
              light
            </button>
            <button
              type="button"
              data-testid="theme-dark"
              aria-pressed={d.theme === "dark"}
              onClick={() => patch({ theme: "dark" })}
            >
              dark
            </button>
          </div>

          <button
            type="button"
            data-testid="density-toggle"
            onClick={() => patch({ density: d.density === "compact" ? "comfortable" : "compact" })}
          >
            {`density: ${d.density}`}
          </button>

          <p data-testid="preview">{`Preview: ${d.theme} / ${d.density}`}</p>

          <button type="button" data-testid="save" onClick={save}>
            save
          </button>
          {st.saveError !== null && <p data-testid="save-error">{`Save failed: ${st.saveError}`}</p>}
        </div>
      )}
    </section>
  );
}
