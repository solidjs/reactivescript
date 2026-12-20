import { useEffect, useReducer, type Dispatch } from "react";
import { fetchArchived, restoreCard, type Archived } from "./api.js";
import { errorMessage } from "./errorMessage";

type ListState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; rows: Archived[] };

type ArchiveState = { list: ListState; restoreError: string | null };

type ArchiveAction =
  | { type: "loaded"; rows: Archived[] }
  | { type: "failed"; message: string }
  | { type: "restoreStart"; id: number }
  | { type: "restoreRollback"; index: number; row: Archived; message: string };

const initialArchive: ArchiveState = { list: { status: "loading" }, restoreError: null };

function archiveReducer(s: ArchiveState, a: ArchiveAction): ArchiveState {
  switch (a.type) {
    case "loaded":
      return { ...s, list: { status: "ready", rows: a.rows } };
    case "failed":
      return { ...s, list: { status: "error", message: a.message } };
    case "restoreStart": {
      if (s.list.status !== "ready") return s;
      const rows = s.list.rows.filter(r => r.id !== a.id);
      return { ...s, restoreError: null, list: { status: "ready", rows } };
    }
    case "restoreRollback": {
      if (s.list.status !== "ready") return s;
      const rows = [...s.list.rows];
      rows.splice(Math.min(Math.max(a.index, 0), rows.length), 0, a.row);
      return { ...s, restoreError: a.message, list: { status: "ready", rows } };
    }
  }
}

function startRestore(dispatch: Dispatch<ArchiveAction>, rows: Archived[], id: number): void {
  const index = rows.findIndex(r => r.id === id);
  if (index < 0) return;
  const row = rows[index];
  dispatch({ type: "restoreStart", id });
  restoreCard(id).catch((e: unknown) =>
    dispatch({ type: "restoreRollback", index, row, message: errorMessage(e) }),
  );
}

export function ArchivePage() {
  const [state, dispatch] = useReducer(archiveReducer, initialArchive);

  useEffect(() => {
    fetchArchived().then(
      rows => dispatch({ type: "loaded", rows }),
      (e: unknown) => dispatch({ type: "failed", message: errorMessage(e) }),
    );
  }, []);

  const list = state.list;
  return (
    <div className="page">
      <h2>Archive</h2>
      <section data-testid="archived" aria-label="Archived cards">
        {list.status === "loading" && <p>loading archive</p>}
        {list.status === "error" && <p role="alert">{`archive error: ${list.message}`}</p>}
        {list.status === "ready" && (
          <ul className="archived">
            {list.rows.map(row => (
              <li key={row.id} className="archived-row">
                <span data-testid="archived-card">{`#${row.id} ${row.title}`}</span>
                <button type="button" data-testid="restore" onClick={() => startRestore(dispatch, list.rows, row.id)}>
                  restore
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {state.restoreError !== null && (
        <p role="alert" data-testid="restore-error">{`restore error: ${state.restoreError}`}</p>
      )}
    </div>
  );
}
