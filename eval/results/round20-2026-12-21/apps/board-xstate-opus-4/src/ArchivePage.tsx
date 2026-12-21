import { useMachine } from "@xstate/react";
import { archiveMachine } from "./archiveMachine";

export function ArchivePage() {
  const [snapshot, send] = useMachine(archiveMachine);
  const { cards, restoring, loadError, restoreError } = snapshot.context;
  const rows = cards.filter(c => !restoring.includes(c.id));
  return (
    <main className="archive-page">
      <h2>Archive</h2>
      {restoreError && <p className="error" role="alert" data-testid="restore-error">{restoreError}</p>}
      <div data-testid="archived">
        {snapshot.matches("loading") && <p>loading archive</p>}
        {snapshot.matches("failed") && (
          <p className="error" role="alert">
            archive error: {loadError}{" "}
            <button data-testid="retry-archive" onClick={() => send({ type: "retry" })}>retry</button>
          </p>
        )}
        {snapshot.matches("ready") && (
          <ul className="archived-list">
            {rows.map(c => (
              <li key={c.id} className="row">
                <span data-testid="archived-card">#{c.id} {c.title}</span>
                <button data-testid="restore" onClick={() => send({ type: "restore", id: c.id })}>restore</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
