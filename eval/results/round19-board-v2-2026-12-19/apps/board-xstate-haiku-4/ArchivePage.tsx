import { useMachine } from "@xstate/react";
import { archiveMachine } from "./archiveMachine";

export function ArchivePage() {
  const [snap, send] = useMachine(archiveMachine);
  const { rows, loadError, restoreError } = snap.context;
  return (
    <section data-testid="archived">
      {snap.matches("loading") && <p>loading archive</p>}
      {snap.matches("failed") && <p>{`archive error: ${loadError ?? ""}`}</p>}
      {snap.matches("ready") && (
        <ul>
          {rows.map((row) => (
            <li key={row.id}>
              <span data-testid="archived-card">{`#${row.id} ${row.title}`}</span>{" "}
              <button type="button" data-testid="restore" onClick={() => send({ type: "restore", id: row.id })}>
                restore
              </button>
            </li>
          ))}
        </ul>
      )}
      {restoreError && <p>{`restore error: ${restoreError}`}</p>}
    </section>
  );
}
