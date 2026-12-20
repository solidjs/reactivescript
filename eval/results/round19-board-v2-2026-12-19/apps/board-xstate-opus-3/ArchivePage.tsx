import { useMachine } from "@xstate/react";
import { archiveMachine, showArchive } from "./archiveMachine";

export function ArchivePage() {
  const [state, send] = useMachine(archiveMachine);
  const { context } = state;
  const rows = showArchive(context);
  return (
    <section className="archive-page">
      <h1>Archive</h1>
      {context.restoreError !== null && <p className="error" role="alert">restore error: {context.restoreError}</p>}
      <div data-testid="archived" className="archived">
        {state.matches("loading") && <p className="muted">loading archive</p>}
        {state.matches("error") && (
          <p className="error">
            archive error: {context.loadError}{" "}
            <button data-testid="retry-archive" onClick={() => send({ type: "retry" })}>retry</button>
          </p>
        )}
        {state.matches("ready") && (
          rows.length ? (
            <ul className="rows">
              {rows.map(r => (
                <li key={r.id} className="row">
                  <span data-testid="archived-card">{`#${r.id} ${r.title}`}</span>
                  <button data-testid="restore" onClick={() => send({ type: "restore", cardId: r.id })}>restore</button>
                </li>
              ))}
            </ul>
          ) : <p className="muted">nothing archived</p>
        )}
      </div>
    </section>
  );
}
