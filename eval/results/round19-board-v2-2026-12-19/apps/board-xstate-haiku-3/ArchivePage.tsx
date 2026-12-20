import { useMachine } from "@xstate/react";
import { archiveMachine } from "./archiveMachine";

export function ArchivePage() {
  const [snap, send] = useMachine(archiveMachine);
  const { status, rows, error, restoreError } = snap.context;
  return (
    <section>
      <div data-testid="archived">
        {status === "loading" && <p>loading archive</p>}
        {status === "error" && <p>{`archive error: ${error}`}</p>}
        {status === "ready" && (
          <div>
            {rows.map((row) => (
              <div key={row.id}>
                <span data-testid="archived-card">{`#${row.id} ${row.title}`}</span>
                <button type="button" data-testid="restore" onClick={() => send({ type: "restore", id: row.id })}>
                  restore
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
      {restoreError && <p data-testid="restore-error">{restoreError}</p>}
    </section>
  );
}
