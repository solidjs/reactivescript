import { useMachine } from "@xstate/react";
import { archiveMachine } from "./archive";

export function ArchivePage() {
  const [snapshot, send] = useMachine(archiveMachine);
  const ctx = snapshot.context;
  const list = ctx.list;
  return (
    <section className="archive" data-testid="archived">
      <h2>Archive</h2>
      {list.state === "loading" && <p className="muted">loading archive</p>}
      {list.state === "failed" && <p className="error">{`archive error: ${list.message}`}</p>}
      {list.state === "ready" && (
        <ul className="archive-list">
          {list.cards
            .filter((card) => !ctx.ops.some((o) => o.meta.kind === "restore" && o.meta.cardId === card.id))
            .map((card) => (
              <li key={card.id} className="archived-row">
                <span data-testid="archived-card">{`#${card.id} ${card.title}`}</span>
                <button type="button" data-testid="restore" onClick={() => send({ type: "restore", cardId: card.id })}>
                  restore
                </button>
              </li>
            ))}
        </ul>
      )}
      {ctx.restoreError !== null && (
        <p className="error" data-testid="restore-error">{`restore error: ${ctx.restoreError}`}</p>
      )}
    </section>
  );
}
