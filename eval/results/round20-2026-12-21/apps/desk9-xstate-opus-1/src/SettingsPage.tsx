import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import { MAX_NAME, nameError, savedLine, settingsMachine } from "./machines/settings";

export function SettingsPage({ actor }: { actor: ActorRefFrom<typeof settingsMachine> }) {
  const snapshot = useSelector(actor, s => s);
  const ctx = snapshot.context;
  const send = actor.send;

  if (snapshot.matches("loading")) return <p data-testid="load">Loading settings…</p>;
  if (snapshot.matches("loadFailed"))
    return (
      <div data-testid="load">
        <p role="alert">{`Could not load settings: ${ctx.loadError}`}</p>
        <button type="button" data-testid="retry-load" onClick={() => send({ type: "load.retry" })}>
          retry
        </button>
      </div>
    );

  const { draft } = ctx;
  const error = nameError(draft.name);
  return (
    <section className="pane settings">
      <p data-testid="saved">{savedLine(ctx)}</p>
      <form
        onSubmit={e => {
          e.preventDefault();
          send({ type: "save" });
        }}
      >
        <label>
          Display name{" "}
          <input
            data-testid="name"
            value={draft.name}
            aria-invalid={error !== null}
            onChange={e => send({ type: "name.change", value: e.target.value })}
          />
        </label>{" "}
        <span data-testid="name-count">{`${draft.name.length}/${MAX_NAME}`}</span>
        {error && (
          <p data-testid="name-error" role="alert">
            {error}
          </p>
        )}
        <div className="toolbar">
          <button
            type="button"
            data-testid="theme-light"
            aria-pressed={draft.theme === "light"}
            onClick={() => send({ type: "theme.set", theme: "light" })}
          >
            light
          </button>
          <button
            type="button"
            data-testid="theme-dark"
            aria-pressed={draft.theme === "dark"}
            onClick={() => send({ type: "theme.set", theme: "dark" })}
          >
            dark
          </button>
          <button type="button" data-testid="density-toggle" onClick={() => send({ type: "density.toggle" })}>
            {draft.density}
          </button>
        </div>
        <p data-testid="preview">{`Preview: ${draft.theme} / ${draft.density}`}</p>
        <button type="submit" data-testid="save">
          save
        </button>
      </form>
      {ctx.saveError && (
        <p data-testid="save-error" role="alert">
          {ctx.saveError}
        </p>
      )}
    </section>
  );
}
