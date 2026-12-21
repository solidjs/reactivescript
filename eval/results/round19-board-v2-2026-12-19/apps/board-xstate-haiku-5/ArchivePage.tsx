import { useMachine } from "@xstate/react";
import { archiveMachine } from "./machines/archive";

export function ArchivePage() {
  const [snap, send] = useMachine(archiveMachine);
  const ctx = snap.context;
  const list = ctx.list;
  return (
    <div style={{ fontFamily: "system-ui, sans-serif", padding: "0 16px", maxWidth: 1100, margin: "0 auto" }}>
      <h1>Archive</h1>
      <section data-testid="archived">
        {list.status === "loading" && <p>loading archive</p>}
        {list.status === "error" && <p role="alert">{`archive error: ${list.message}`}</p>}
        {list.status === "loaded" && (
          <ul style={{ listStyle: "none", padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
            {list.items
              .filter(item => !ctx.restores.some(r => r.id === item.id))
              .map(item => (
                <li key={item.id} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <span data-testid="archived-card" style={{ flex: "1 1 auto" }}>
                    {`#${item.id} ${item.title}`}
                  </span>
                  <button data-testid="restore" onClick={() => send({ type: "RESTORE", id: item.id })}>
                    restore
                  </button>
                </li>
              ))}
          </ul>
        )}
      </section>
      {ctx.restoreError !== undefined && (
        <p role="alert" data-testid="restore-error">{`restore error: ${ctx.restoreError}`}</p>
      )}
    </div>
  );
}
