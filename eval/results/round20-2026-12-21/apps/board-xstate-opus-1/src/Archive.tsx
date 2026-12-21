import { useMachine } from "@xstate/react";
import { archiveMachine, archivedView } from "./archiveMachine";

export default function Archive() {
  const [snapshot, send] = useMachine(archiveMachine);
  const { context } = snapshot;
  const rows = archivedView(context);

  return (
    <section className="archive-page" aria-label="Archive">
      <h2>Archive</h2>
      {context.restoreError && <p className="error" data-testid="restore-error" role="alert">{context.restoreError}</p>}
      <div data-testid="archived">
        {snapshot.matches("loading") && <p className="muted">loading archive</p>}
        {snapshot.matches("failed") && (
          <div className="error" role="alert">
            <span>{context.loadError}</span>{" "}
            <button type="button" data-testid="retry-archive" onClick={() => send({ type: "retry" })}>retry</button>
          </div>
        )}
        {snapshot.matches("ready") && (
          rows.length === 0 ? <p className="muted">nothing archived</p> : (
            <ul className="cards">
              {rows.map(card => (
                <li key={card.id} className="card-row">
                  <span className="card" data-testid="archived-card">{`#${card.id} ${card.title}`}</span>
                  <button type="button" data-testid="restore" onClick={() => send({ type: "restore", id: card.id })}>restore</button>
                </li>
              ))}
            </ul>
          )
        )}
      </div>
    </section>
  );
}
