import { useMachine } from "@xstate/react";
import { archiveMachine, shownArchive } from "./archiveMachine";

export function ArchivePage() {
  const [state, send] = useMachine(archiveMachine);
  const { context } = state;
  return (
    <section className="archive-page">
      <h2>Archive</h2>
      {context.restoreError !== null && (
        <p className="error" role="alert" data-testid="restore-error">restore error: {context.restoreError}</p>
      )}
      <div data-testid="archived">
        {state.matches("loading") && <p>loading archive</p>}
        {state.matches("failed") && (
          <p className="error">
            <span>archive error: {context.loadError}</span>{" "}
            <button data-testid="retry-archive" onClick={() => send({ type: "retry" })}>retry</button>
          </p>
        )}
        {state.matches("loaded") && (
          <ul className="list">
            {shownArchive(context).map(a => (
              <li key={a.id} className="row">
                <span data-testid="archived-card">#{a.id} {a.title}</span>
                <button data-testid="restore" onClick={() => send({ type: "restore", id: a.id })}>restore</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
