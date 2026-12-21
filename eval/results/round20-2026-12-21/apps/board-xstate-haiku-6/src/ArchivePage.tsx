import { useActorRef, useSelector } from "@xstate/react";
import { archiveMachine } from "./archiveMachine";

export function ArchivePage() {
  const archive = useActorRef(archiveMachine);
  const load = useSelector(archive, (s) => s.context.load);
  const rows = useSelector(archive, (s) => s.context.rows);
  const restoreError = useSelector(archive, (s) => s.context.restoreError);

  return (
    <section>
      <h2>Archive</h2>
      <div data-testid="archived">
        {load.status === "loading" && "loading archive"}
        {load.status === "error" && `archive error: ${load.message}`}
        {load.status === "ready" && (
          <ul style={{ listStyle: "none", padding: 0 }}>
            {rows.map((row) => (
              <li key={row.id} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <span data-testid="archived-card">{`#${row.id} ${row.title}`}</span>
                <button data-testid="restore" onClick={() => archive.send({ type: "restore", id: row.id })}>
                  restore
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {restoreError && <p role="alert" data-testid="restore-error">{restoreError}</p>}
    </section>
  );
}
