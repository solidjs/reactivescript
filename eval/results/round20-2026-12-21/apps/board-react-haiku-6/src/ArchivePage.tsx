import { useEffect, useState, type CSSProperties } from "react";
import { fetchArchived, restoreCard } from "./api";
import { messageOf } from "./boardState";

type Row = { id: number; title: string };
type ListState = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; rows: Row[] };

function insertRow(rows: Row[], index: number, row: Row): Row[] {
  const next = [...rows];
  next.splice(Math.max(0, Math.min(index, next.length)), 0, row);
  return next;
}

export function ArchivePage() {
  const [list, setList] = useState<ListState>({ status: "loading" });
  const [restoreError, setRestoreError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetchArchived().then(
      rows => {
        if (alive) setList({ status: "ready", rows });
      },
      (e: unknown) => {
        if (alive) setList({ status: "error", message: messageOf(e) });
      },
    );
    return () => {
      alive = false;
    };
  }, []);

  function restore(row: Row, index: number) {
    setRestoreError(null);
    setList(prev => (prev.status === "ready" ? { status: "ready", rows: prev.rows.filter(r => r.id !== row.id) } : prev));
    restoreCard(row.id).catch((e: unknown) => {
      setList(prev =>
        prev.status === "ready" && !prev.rows.some(r => r.id === row.id)
          ? { status: "ready", rows: insertRow(prev.rows, index, row) }
          : prev,
      );
      setRestoreError(`restore error: ${messageOf(e)}`);
    });
  }

  return (
    <section>
      <h2 style={headingStyle}>Archive</h2>
      <div data-testid="archived">
        {list.status === "loading" && "loading archive"}
        {list.status === "error" && `archive error: ${list.message}`}
        {list.status === "ready" && (
          <ul style={listStyle}>
            {list.rows.map((row, index) => (
              <li key={row.id} style={rowStyle}>
                <span data-testid="archived-card">{`#${row.id} ${row.title}`}</span>
                <button type="button" data-testid="restore" onClick={() => restore(row, index)}>
                  restore
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {restoreError !== null && <p role="alert" data-testid="restore-error">{restoreError}</p>}
    </section>
  );
}

const headingStyle: CSSProperties = { fontSize: 18, margin: "4px 0 12px" };
const listStyle: CSSProperties = { listStyle: "none", margin: 0, padding: 0 };
const rowStyle: CSSProperties = { display: "flex", alignItems: "center", gap: 8, marginBottom: 6 };
