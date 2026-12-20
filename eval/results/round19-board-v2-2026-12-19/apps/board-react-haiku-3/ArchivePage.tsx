import { useEffect, useRef, useState } from "react";
import type { Archived } from "./api.js";
import { fetchArchived, restoreCard } from "./api.js";
import { insertAt, messageOf } from "./boardState.js";
import type { Load } from "./boardState.js";

export default function ArchivePage() {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [rows, setRows] = useState<Archived[]>([]);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    fetchArchived().then(
      list => {
        setRows(list);
        setLoad({ status: "ok" });
      },
      (error: unknown) => setLoad({ status: "error", message: messageOf(error) }),
    );
  }, []);

  function restore(row: Archived) {
    const index = rows.findIndex(r => r.id === row.id);
    setRestoreError(null);
    setRows(current => current.filter(r => r.id !== row.id));
    restoreCard(row.id).catch((error: unknown) => {
      setRows(current => insertAt(current, index, row));
      setRestoreError(messageOf(error));
    });
  }

  return (
    <section>
      <h2 style={{ fontSize: "1.1rem", margin: "0 0 8px" }}>Archive</h2>
      <div data-testid="archived">
        {load.status === "loading" && <p>loading archive</p>}
        {load.status === "error" && <p>{`archive error: ${load.message}`}</p>}
        {load.status === "ok" && (
          <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 6 }}>
            {rows.map(row => (
              <li key={row.id} style={{ display: "flex", flexWrap: "nowrap", gap: 8, alignItems: "center" }}>
                <span data-testid="archived-card">{`#${row.id} ${row.title}`}</span>
                <button type="button" data-testid="restore" style={{ flexShrink: 0 }} onClick={() => restore(row)}>
                  restore
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {restoreError !== null && <p>{`restore error: ${restoreError}`}</p>}
    </section>
  );
}
