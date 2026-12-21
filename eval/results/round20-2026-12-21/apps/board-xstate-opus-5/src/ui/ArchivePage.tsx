import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import { viewArchive, type archiveMachine } from "../archive/archiveMachine";

type ArchiveRef = ActorRefFrom<typeof archiveMachine>;

export function ArchivePage({ actor }: { actor: ArchiveRef }) {
  const context = useSelector(actor, s => s.context);
  const status = useSelector(actor, s => (s.matches("ready") ? "ready" : s.matches("failed") ? "failed" : "loading"));
  const rows = viewArchive(context);

  return (
    <section className="archive-page">
      <h2>Archive</h2>
      {context.restoreError !== null && (
        <p className="error" role="alert" data-testid="restore-error">restore error: {context.restoreError}</p>
      )}
      <div data-testid="archived">
        {status === "loading" && <p className="muted">loading archive</p>}
        {status === "failed" && (
          <p className="error">
            archive error: {context.loadError}{" "}
            <button type="button" data-testid="retry-archive" onClick={() => actor.send({ type: "retry" })}>retry</button>
          </p>
        )}
        {status === "ready" && (
          <ul className="archived-list">
            {rows.map(card => (
              <li key={card.id} className="card-row">
                <span className="card" data-testid="archived-card">#{card.id} {card.title}</span>
                <button type="button" data-testid="restore" onClick={() => actor.send({ type: "restore", id: card.id })}>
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
