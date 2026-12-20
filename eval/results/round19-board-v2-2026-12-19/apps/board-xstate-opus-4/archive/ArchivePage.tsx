import { useMachine } from "@xstate/react";
import { archiveMachine } from "./machine";

export function ArchivePage() {
  const [snapshot, send] = useMachine(archiveMachine);
  const { list, restoring, loadError, restoreError } = snapshot.context;
  const rows = list.filter(c => !restoring.some(r => r.id === c.id));
  return (
    <section className="archive-page">
      <h2>Archive</h2>
      {restoreError !== null && <p className="error" role="alert" data-testid="restore-error">restore error: {restoreError}</p>}
      <div data-testid="archived">
        {snapshot.matches("loading") && <p className="muted">loading archive</p>}
        {snapshot.matches("failed") && (
          <p className="error">
            archive error: {loadError}{" "}
            <button type="button" data-testid="retry-archive" onClick={() => send({ type: "retry" })}>
              retry
            </button>
          </p>
        )}
        {snapshot.matches("ready") && (
          <ul className="archived-list">
            {rows.map(c => (
              <li key={c.id}>
                <span data-testid="archived-card">
                  #{c.id} {c.title}
                </span>{" "}
                <button type="button" data-testid="restore" onClick={() => send({ type: "restore", id: c.id })}>
                  restore
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
