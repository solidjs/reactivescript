import { useEffect, useState } from "react";
import * as api from "./api.js";
import type { Archived } from "./api.js";
import { errorMessage, nextSeq } from "./util";

type ListState =
  | { status: "loading"; token: number; rows: Archived[] }
  | { status: "error"; token: number; rows: Archived[]; error: string }
  | { status: "ok"; token: number; rows: Archived[] };

export default function ArchivePage() {
  const [list, setList] = useState<ListState>(() => ({ status: "loading", token: 0, rows: [] }));
  // ids whose restore is still waiting for the server
  const [restoring, setRestoring] = useState<number[]>([]);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const load = (token: number) => {
    api.fetchArchived().then(
      rows => setList(l => (l.token === token ? { status: "ok", token, rows } : l)),
      (e: unknown) => setList(l => (l.token === token ? { status: "error", token, rows: [], error: errorMessage(e) } : l)),
    );
  };

  useEffect(() => {
    let live = true;
    api.fetchArchived().then(
      rows => { if (live) setList(l => (l.token === 0 ? { status: "ok", token: 0, rows } : l)); },
      (e: unknown) => { if (live) setList(l => (l.token === 0 ? { status: "error", token: 0, rows: [], error: errorMessage(e) } : l)); },
    );
    return () => { live = false; };
  }, []);

  const retry = () => {
    const token = nextSeq();
    setList({ status: "loading", token, rows: [] });
    load(token);
  };

  const restore = (id: number) => {
    if (restoring.includes(id)) return;
    setRestoreError(null);
    setRestoring(r => [...r, id]);
    api.restoreCard(id).then(
      () => {
        setList(l => ({ ...l, rows: l.rows.filter(r => r.id !== id) }));
        setRestoring(r => r.filter(x => x !== id));
      },
      (e: unknown) => {
        setRestoring(r => r.filter(x => x !== id));
        setRestoreError(`restore error: ${errorMessage(e)}`);
      },
    );
  };

  const shown = list.rows.filter(r => !restoring.includes(r.id));

  return (
    <section className="archive-page">
      <h2>Archive</h2>
      {restoreError && <p className="error" data-testid="restore-error" role="alert">{restoreError}</p>}
      <div data-testid="archived">
        {list.status === "loading" && <p>loading archive</p>}
        {list.status === "error" && (
          <p>
            <span role="alert">archive error: {list.error}</span>{" "}
            <button type="button" data-testid="retry-archive" onClick={retry}>retry</button>
          </p>
        )}
        {list.status === "ok" && (
          <ul>
            {shown.map(r => (
              <li key={r.id}>
                <span data-testid="archived-card">#{r.id} {r.title}</span>{" "}
                <button type="button" data-testid="restore" onClick={() => restore(r.id)}>restore</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
