import { useActorRef, useSelector } from "@xstate/react";
import { archiveMachine } from "./machine.js";

export default function ArchivePage() {
  const archive = useActorRef(archiveMachine);
  const status = useSelector(archive, (s) => s.value);
  const items = useSelector(archive, (s) => s.context.items);
  const error = useSelector(archive, (s) => s.context.error);
  const restoreError = useSelector(archive, (s) => s.context.restoreError);

  return (
    <main>
      <section data-testid="archived">
        {status === "loading" && <p>loading archive</p>}
        {status === "error" && <p role="alert">{`archive error: ${error ?? ""}`}</p>}
        {status === "loaded" && (
          <ul style={{ listStyle: "none", padding: 0 }}>
            {items.map((item) => (
              <li key={item.id} style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <span data-testid="archived-card">{`#${item.id} ${item.title}`}</span>
                <button type="button" data-testid="restore" onClick={() => archive.send({ type: "RESTORE", id: item.id })}>
                  restore
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {restoreError && <p role="alert">{restoreError}</p>}
    </main>
  );
}
