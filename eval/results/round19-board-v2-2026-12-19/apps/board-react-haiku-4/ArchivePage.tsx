import { useEffect, useRef, useState, type CSSProperties } from "react";
import { fetchArchived, restoreCard, type Archived } from "./api";
import { errorMessage, type Status } from "./board";

type ArchiveList = { status: Status; rows: Archived[] };

function insertAt<T>(rows: T[], index: number, row: T): T[] {
  const next = [...rows];
  next.splice(Math.min(index, next.length), 0, row);
  return next;
}

export default function ArchivePage() {
  const [list, setList] = useState<ArchiveList>({ status: { kind: "loading" }, rows: [] });
  const [restoreError, setRestoreError] = useState<string | null>(null);

  // Loads the list once per page. A StrictMode re-run of the effect keeps the first load's answer.
  const mounted = useRef(false);
  const loadStarted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    if (!loadStarted.current) {
      loadStarted.current = true;
      fetchArchived().then(
        rows => {
          if (mounted.current) setList({ status: { kind: "ok" }, rows });
        },
        (e: unknown) => {
          if (mounted.current) setList({ status: { kind: "error", message: errorMessage(e) }, rows: [] });
        },
      );
    }
    return () => {
      mounted.current = false;
    };
  }, []);

  function restore(id: number) {
    const index = list.rows.findIndex(r => r.id === id);
    if (index < 0) return;
    const row = list.rows[index];
    setRestoreError(null);
    setList(l => ({ ...l, rows: l.rows.filter(r => r.id !== id) }));
    restoreCard(id).then(
      () => {},
      (e: unknown) => {
        const message = errorMessage(e);
        setList(l => ({ ...l, rows: insertAt(l.rows, index, row) }));
        setRestoreError(message);
      },
    );
  }

  return (
    <div>
      <h2 style={styles.heading}>Archive</h2>
      <div data-testid="archived">
        {list.status.kind === "loading" && <p style={styles.muted}>loading archive</p>}
        {list.status.kind === "error" && <p style={styles.error}>{`archive error: ${list.status.message}`}</p>}
        {list.status.kind === "ok" && (
          <ul style={styles.list}>
            {list.rows.map(row => (
              <li key={row.id} style={styles.row}>
                <div data-testid="archived-card">{`#${row.id} ${row.title}`}</div>
                <button type="button" data-testid="restore" onClick={() => restore(row.id)} style={styles.button}>
                  restore
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {restoreError !== null && <p style={styles.error}>{`restore error: ${restoreError}`}</p>}
    </div>
  );
}

const styles = {
  heading: { fontSize: 18, margin: "4px 0 10px" } satisfies CSSProperties,
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 } satisfies CSSProperties,
  row: { display: "flex", gap: 8, alignItems: "center", justifyContent: "space-between", maxWidth: 560 } satisfies CSSProperties,
  button: { padding: "4px 8px", cursor: "pointer" } satisfies CSSProperties,
  error: { color: "#b91c1c", margin: "6px 0" } satisfies CSSProperties,
  muted: { color: "#6b7280" } satisfies CSSProperties,
};
