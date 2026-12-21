import { useMachine } from "@xstate/react";
import { archiveMachine, archiveView } from "./archiveMachine";

export function ArchivePage() {
  const [snapshot, send] = useMachine(archiveMachine);
  const { context } = snapshot;
  return (
    <main className="archive-page">
      <h1>Archive</h1>
      {context.restoreError !== null && (
        <p className="error" role="alert" data-testid="restore-error">
          restore error: {context.restoreError}
        </p>
      )}
      <div data-testid="archived">
        {snapshot.matches("loading") && <p>loading archive</p>}
        {snapshot.matches("failed") && (
          <p className="error" role="alert">
            archive error: {context.error}{" "}
            <button type="button" data-testid="retry-archive" onClick={() => send({ type: "retry" })}>
              retry
            </button>
          </p>
        )}
        {snapshot.matches("ready") && (
          <ul className="list">
            {archiveView(context).map(a => (
              <li key={a.id} className="row">
                <span data-testid="archived-card">{`#${a.id} ${a.title}`}</span>
                <button type="button" data-testid="restore" onClick={() => send({ type: "restore", id: a.id })}>
                  restore
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
