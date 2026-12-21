import { useEffect, useState, useSyncExternalStore } from "react";
import { ArchiveStore, archiveView } from "./archiveStore";

export default function Archive() {
  const [store] = useState(() => new ArchiveStore());
  useEffect(() => {
    store.start();
    return store.stop;
  }, [store]);
  const s = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const cards = archiveView(s);

  return (
    <section className="archive-page" aria-labelledby="archive-heading">
      <h2 id="archive-heading">Archive</h2>
      {s.restoreError !== null && (
        <p className="error" aria-live="polite">
          restore error: {s.restoreError}
        </p>
      )}
      <div data-testid="archived">
        {s.status === "loading" && <p className="muted">loading archive</p>}
        {s.status === "error" && <p className="error">archive error: {s.error}</p>}
        {s.status === "ready" && cards.length === 0 && <p className="muted">nothing archived</p>}
        {s.status === "ready" && cards.length > 0 && (
          <ul className="archived-list">
            {cards.map(c => (
              <li key={c.id} className="archived-row">
                <span data-testid="archived-card">
                  #{c.id} {c.title}
                </span>
                <button type="button" data-testid="restore" onClick={() => store.restore(c.id)}>
                  restore
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
