import { useEffect, useState } from "react";
import { fetchArchived, restoreCard, type Archived } from "./api.js";
import { errorMessage, type Status } from "./board.js";

type ListState = { status: Status; rows: Archived[]; error: string };

export default function ArchivePage() {
  const [list, setList] = useState<ListState>({ status: "loading", rows: [], error: "" });
  const [restoreError, setRestoreError] = useState("");

  useEffect(() => {
    let live = true;
    fetchArchived().then(
      rows => { if (live) setList({ status: "ready", rows, error: "" }); },
      e => { if (live) setList({ status: "error", rows: [], error: errorMessage(e) }); },
    );
    return () => { live = false; };
  }, []);

  function restore(row: Archived) {
    const index = list.rows.indexOf(row);
    setRestoreError("");
    setList(prev => ({ ...prev, rows: prev.rows.filter(r => r.id !== row.id) }));
    restoreCard(row.id).then(
      () => {},
      e => {
        setList(prev => ({
          ...prev,
          rows: index < 0 ? [...prev.rows, row] : [...prev.rows.slice(0, index), row, ...prev.rows.slice(index)],
        }));
        setRestoreError(errorMessage(e));
      },
    );
  }

  return (
    <div className="archive">
      <h2>Archive</h2>
      <section data-testid="archived">
        {list.status === "loading" && <p>loading archive</p>}
        {list.status === "error" && <p role="alert">{`archive error: ${list.error}`}</p>}
        {list.status === "ready" && (
          <ul>
            {list.rows.map(row => (
              <li key={row.id} className="item-row">
                <span data-testid="archived-card">{`#${row.id} ${row.title}`}</span>
                <button type="button" data-testid="restore" onClick={() => restore(row)}>restore</button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {restoreError && <p role="alert">{`restore error: ${restoreError}`}</p>}
    </div>
  );
}
