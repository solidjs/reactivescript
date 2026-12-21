import { useMachine } from "@xstate/react";
import { archiveMachine } from "./archiveMachine";

export default function ArchivePage() {
  const [snap, send] = useMachine(archiveMachine);
  const ctx = snap.context;
  const rows = ctx.list?.filter((card) => !ctx.restored.includes(card.id)) ?? [];

  return (
    <section data-testid="archive-page" style={{ fontFamily: "system-ui, sans-serif" }}>
      <div data-testid="archived">
        {ctx.list === null && ctx.listError === null && <p>loading archive</p>}
        {ctx.list === null && ctx.listError !== null && <p>{`archive error: ${ctx.listError}`}</p>}
        {ctx.list !== null && (
          <ul style={{ listStyle: "none", padding: 0 }}>
            {rows.map((card) => (
              <li key={card.id} style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 4 }}>
                <span data-testid="archived-card">{`#${card.id} ${card.title}`}</span>
                <button type="button" data-testid="restore" onClick={() => send({ type: "restore", id: card.id })}>
                  restore
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {ctx.restoreError && <p data-testid="restore-error">{ctx.restoreError}</p>}
    </section>
  );
}
