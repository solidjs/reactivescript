import { useEffect, useState } from "react";
import { fetchArchived, restoreCard, type Archived } from "./api";
import { messageOf } from "./boardState";

type ArchiveState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; rows: Archived[] };

export function ArchivePage() {
  const [state, setState] = useState<ArchiveState>({ status: "loading" });
  const [restoreError, setRestoreError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetchArchived().then(
      (rows) => {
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

  function restore(row: Archived, index: number) {
    setRestoreError(null);
    setState((prev) =>
      prev.status === "ready" ? { status: "ready", rows: prev.rows.filter((r) => r.id !== row.id) } : prev,
    );
    restoreCard(row.id).catch((e: unknown) => {
      setState((prev) => {
        if (prev.status !== "ready" || prev.rows.some((r) => r.id === row.id)) return prev;
        const rows = [...prev.rows];
        rows.splice(Math.min(index, rows.length), 0, row);
        return { status: "ready", rows };
      });
      setRestoreError(messageOf(e));
    });
  }

  return (
    <section>
      <h2>Archive</h2>
      {restoreError && (
        <p role="alert" data-testid="restore-error">
          {`restore error: ${restoreError}`}
        </p>
      )}
      <div data-testid="archived">
        {state.status === "loading" && <p>loading archive</p>}
        {state.status === "error" && <p>{`archive error: ${state.message}`}</p>}
        {state.status === "ready" && (
          <ul style={{ listStyle: "none", padding: 0 }}>
            {state.rows.map((row, index) => (
              <li key={row.id} style={{ display: "flex", gap: "6px", alignItems: "center", marginBottom: "6px" }}>
                <span data-testid="archived-card">{`#${row.id} ${row.title}`}</span>
                <button type="button" data-testid="restore" onClick={() => restore(row, index)}>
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
