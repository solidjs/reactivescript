import { useMachine } from "@xstate/react";
import { archiveMachine, shownArchive } from "./archiveMachine";

export default function ArchivePage() {
  const [snapshot, send] = useMachine(archiveMachine);
  const ctx = snapshot.context;
  const rows = shownArchive(ctx);
  return (
    <div className="archive-page">
      <div data-testid="archived" className="archived">
        {snapshot.matches("loading") && <p>loading archive</p>}
        {snapshot.matches("error") && <p className="error">archive error: {ctx.loadError}</p>}
        {snapshot.matches("ready") && (
          <ul>
            {rows.map(row => (
              <li key={row.id}>
                <span data-testid="archived-card">
                  #{row.id} {row.title}
                </span>{" "}
                <button type="button" data-testid="restore" onClick={() => send({ type: "RESTORE", id: row.id })}>
                  restore
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {ctx.restoreError !== null && <p className="error">restore error: {ctx.restoreError}</p>}
    </div>
  );
}
