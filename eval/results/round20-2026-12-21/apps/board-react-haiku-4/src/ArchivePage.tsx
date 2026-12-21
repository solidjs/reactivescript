import { useEffect, useState } from "react";
import { fetchArchived, restoreCard, type Archived } from "./api.js";
import { messageOf } from "./boardState";

type ArchiveState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; rows: Archived[] };

export default function ArchivePage() {
  const [state, setState] = useState<ArchiveState>({ status: "loading" });
  const [restoreError, setRestoreError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetchArchived().then(
      rows => {
        if (live) setState({ status: "ready", rows });
      },
      (e: unknown) => {
        if (live) setState({ status: "error", message: messageOf(e) });
      },
    );
    return () => {
      live = false;
    };
  }, []);

  function restore(id: number) {
    if (state.status !== "ready") return;
    const index = state.rows.findIndex(r => r.id === id);
    if (index === -1) return;
    const row = state.rows[index];
    setRestoreError(null);
    setState({ status: "ready", rows: state.rows.filter(r => r.id !== id) });
    restoreCard(id).catch((e: unknown) => {
      setState(s => {
        if (s.status !== "ready") return s;
        const rows = [...s.rows];
        rows.splice(Math.min(index, rows.length), 0, row);
        return { status: "ready", rows };
      });
      setRestoreError(`restore error: ${messageOf(e)}`);
    });
  }

  return (
    <main className="archive-page">
      <h1>Archive</h1>
      {restoreError && <p role="alert" data-testid="restore-error">{restoreError}</p>}
      <section data-testid="archived" aria-label="Archived cards">
        {state.status === "loading" && <p>loading archive</p>}
        {state.status === "error" && <p role="alert">{`archive error: ${state.message}`}</p>}
        {state.status === "ready" && (
          <ul className="archived-list">
            {state.rows.map(row => (
              <li key={row.id} className="archived-row">
                <div data-testid="archived-card">{`#${row.id} ${row.title}`}</div>
                <button type="button" data-testid="restore" onClick={() => restore(row.id)}>
                  restore
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
