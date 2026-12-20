import { useMachine } from "@xstate/react";
import { archiveMachine } from "./archiveMachine";

export function ArchivePage() {
  const [snap, send] = useMachine(archiveMachine);
  const { archived, loadError, restoring, restoreError } = snap.context;
  return (
    <section>
      <div data-testid="archived">
        {archived === null ? (
          <p>{loadError ? `archive error: ${loadError}` : "loading archive"}</p>
        ) : (
          <ul>
            {archived
              .filter(a => !restoring.some(r => r.id === a.id))
              .map(a => (
                <li key={a.id}>
                  <span data-testid="archived-card">{`#${a.id} ${a.title}`}</span>
                  <button data-testid="restore" onClick={() => send({ type: "RESTORE", id: a.id })}>
                    restore
                  </button>
                </li>
              ))}
          </ul>
        )}
      </div>
      {restoreError && <p data-testid="restore-error">{`restore error: ${restoreError}`}</p>}
    </section>
  );
}
