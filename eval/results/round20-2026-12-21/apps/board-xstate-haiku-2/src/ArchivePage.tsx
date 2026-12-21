import { useMachine } from "@xstate/react";
import { archiveMachine } from "./machines/archiveMachine";

export function ArchivePage() {
  const [snap, send] = useMachine(archiveMachine);
  const { cards, loadError, restoreError } = snap.context;

  return (
    <section>
      <h2>Archive</h2>
      <div data-testid="archived">
        {snap.matches("loading") && "loading archive"}
        {snap.matches("failed") && `archive error: ${loadError}`}
        {snap.matches("loaded") && (
          <ul>
            {cards.map((card) => (
              <li key={card.key}>
                <span data-testid="archived-card">{`#${card.id} ${card.title}`}</span>
                <button type="button" data-testid="restore" onClick={() => send({ type: "restore", id: card.id })}>
                  restore
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {restoreError && <p role="alert">{restoreError}</p>}
    </section>
  );
}
