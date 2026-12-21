import { useEffect, useState, useSyncExternalStore } from "react";
import { ArchiveStore } from "./archiveStore";

export function ArchivePage() {
  const [store] = useState(() => new ArchiveStore());
  useEffect(() => {
    store.start();
    return () => store.stop();
  }, [store]);
  const view = useSyncExternalStore(store.subscribe, store.getSnapshot);

  return (
    <section className="archive">
      <h2>Archive</h2>
      {view.restoreError && (
        <p className="error" role="alert" data-testid="restore-error">
          restore error: {view.restoreError}
        </p>
      )}
      <div data-testid="archived">
        {view.status === "loading" && <p>loading archive</p>}
        {view.status === "error" && <p className="error">archive error: {view.error}</p>}
        {view.status === "ready" && (
          <ul className="rows">
            {view.rows.map(r => (
              <li key={r.id} className="row">
                <span data-testid="archived-card">{`#${r.id} ${r.title}`}</span>
                <button type="button" data-testid="restore" onClick={() => store.restore(r.id)}>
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
