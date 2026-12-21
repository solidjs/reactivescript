import { useMachine } from "@xstate/react";
import { archiveMachine } from "./archiveMachine";

export default function ArchivePage() {
  const [snap, send] = useMachine(archiveMachine);
  const ctx = snap.context;
  const rows = ctx.items.filter(i => !ctx.restoring.some(r => r.cardId === i.id));
  return (
    <section data-testid="archive-page">
      <div data-testid="archived">
        {ctx.status === "loading" && "loading archive"}
        {ctx.status === "failed" && `archive error: ${ctx.error ?? ""}`}
        {ctx.status === "loaded" && (
          <ul style={{ listStyle: "none", padding: 0 }}>
            {rows.map(row => (
              <li key={row.id} style={{ display: "flex", alignItems: "stretch", gap: 4, listStyle: "none", margin: "6px 0" }}>
                <span data-testid="archived-card" style={{ flex: "1 1 auto", height: 30, display: "flex", alignItems: "center" }}>
                  {`#${row.id} ${row.title}`}
                </span>
                <button type="button" data-testid="restore" onClick={() => send({ type: "restore", cardId: row.id })} style={{ height: 30, padding: "0 6px" }}>
                  restore
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {ctx.restoreError && <p role="alert">{ctx.restoreError}</p>}
    </section>
  );
}
