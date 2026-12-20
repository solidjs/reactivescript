import { useMachine } from "@xstate/react";
import { archiveMachine } from "./archive";
import { nextOpId } from "./writes";

export function ArchivePage() {
  const [snap, send] = useMachine(archiveMachine);
  const ctx = snap.context;
  const rows = ctx.rows.filter(r => !ctx.ops.some(o => o.write.kind === "restore" && o.write.id === r.id));
  return (
    <section data-testid="archived">
      {snap.matches("loading") && <p>loading archive</p>}
      {snap.matches("error") && <p>archive error: {ctx.loadError}</p>}
      {ctx.restoreError && <p role="alert">restore error: {ctx.restoreError}</p>}
      {snap.matches("ready") && (
        <ul style={{ listStyle: "none", padding: 0 }}>
          {rows.map(r => (
            <li key={r.id}>
              <span data-testid="archived-card">
                #{r.id} {r.title}
              </span>{" "}
              <button type="button" data-testid="restore" onClick={() => send({ type: "RESTORE", id: r.id, opId: nextOpId() })}>
                restore
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
