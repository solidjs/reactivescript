import { useSelector } from "@xstate/react";
import { archivedRows, type ArchiveRef } from "./machines/archive";

export function ArchivePage({ actor }: { actor: ArchiveRef }) {
  const snapshot = useSelector(actor, s => s);
  const { context } = snapshot;
  const rows = archivedRows(context);
  return (
    <section className="archive-page">
      <h1>Archive</h1>
      {context.restoreError !== null && (
        <p className="error" role="alert" data-testid="restore-error">restore error: {context.restoreError}</p>
      )}
      <div data-testid="archived">
        {snapshot.matches("loading") && <p className="muted">loading archive</p>}
        {snapshot.matches("failed") && (
          <p className="error">
            archive error: {context.error}{" "}
            <button type="button" data-testid="retry-archive" onClick={() => actor.send({ type: "retry" })}>retry</button>
          </p>
        )}
        {snapshot.matches("ready") && (
          rows.length === 0 ? <p className="muted">nothing archived</p> : (
            <ul className="rows">
              {rows.map(a => (
                <li key={a.id}>
                  <span data-testid="archived-card">{`#${a.id} ${a.title}`}</span>
                  <button type="button" data-testid="restore" onClick={() => actor.send({ type: "restore", id: a.id })}>restore</button>
                </li>
              ))}
            </ul>
          )
        )}
      </div>
    </section>
  );
}
