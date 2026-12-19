import { useMachine } from "@xstate/react";
import { archiveMachine, shownArchive } from "./archiveMachine";

export function ArchivePage() {
  const [snapshot, send] = useMachine(archiveMachine);
  const { context } = snapshot;
  return (
    <div className="archive-page">
      <h2>Archive</h2>
      {context.restoreError !== null && (
        <p className="error" role="alert" data-testid="restore-error">restore error: {context.restoreError}</p>
      )}
      <section data-testid="archived" aria-label="Archived cards">
        {snapshot.matches("loading") && <p className="muted">loading archive</p>}
        {snapshot.matches("failed") && (
          <div className="error">
            <span>archive error: {context.error}</span>{" "}
            <button type="button" data-testid="retry-archive" onClick={() => send({ type: "retry" })}>retry</button>
          </div>
        )}
        {snapshot.matches("ready") && (
          <ul className="cards">
            {shownArchive(context).map(card => (
              <li key={card.id} className="card-row">
                <span data-testid="archived-card">{`#${card.id} ${card.title}`}</span>
                <button type="button" data-testid="restore" onClick={() => send({ type: "card.restore", cardId: card.id })}>
                  restore
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
