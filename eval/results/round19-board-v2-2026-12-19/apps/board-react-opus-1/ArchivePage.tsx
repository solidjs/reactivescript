import { useEffect, useReducer, useRef } from "react";
import * as api from "./api.js";
import type { Archived } from "./api";
import { errorMessage } from "./model";

type State = {
  list: { status: "loading" } | { status: "error"; message: string } | { status: "ok"; rows: Archived[] };
  /** restores the server has not answered yet */
  pending: number[];
  epoch: number;
  error: string | null;
};

type Action =
  | { type: "loaded"; rows: Archived[] }
  | { type: "failed"; message: string }
  | { type: "refreshed"; epoch: number; rows: Archived[] }
  | { type: "start"; id: number }
  | { type: "accepted"; id: number }
  | { type: "declined"; id: number; message: string };

const init = (): State => ({ list: { status: "loading" }, pending: [], epoch: 0, error: null });

function dropOne(list: number[], id: number) {
  const i = list.indexOf(id);
  return i < 0 ? list : [...list.slice(0, i), ...list.slice(i + 1)];
}

function reducer(s: State, a: Action): State {
  switch (a.type) {
    case "loaded":
      return s.list.status === "loading" ? { ...s, list: { status: "ok", rows: a.rows } } : s;
    case "failed":
      return s.list.status === "loading" ? { ...s, list: { status: "error", message: a.message } } : s;
    case "refreshed":
      if (s.list.status !== "ok" || a.epoch !== s.epoch || s.pending.length) return s;
      return { ...s, list: { status: "ok", rows: a.rows } };
    case "start":
      return { ...s, pending: [...s.pending, a.id], epoch: s.epoch + 1, error: null };
    case "accepted":
    case "declined": {
      if (!s.pending.includes(a.id)) return s;
      const pending = dropOne(s.pending, a.id);
      let list = s.list;
      if (a.type === "accepted" && list.status === "ok") list = { ...list, rows: list.rows.filter(r => r.id !== a.id) };
      return {
        ...s,
        list,
        pending,
        error: a.type === "declined" ? a.message : s.error,
      };
    }
  }
}

export default function ArchivePage() {
  const [state, dispatch] = useReducer(reducer, undefined, init);

  useEffect(() => {
    api.fetchArchived().then(
      rows => dispatch({ type: "loaded", rows }),
      e => dispatch({ type: "failed", message: errorMessage(e) }),
    );
  }, []);

  // Restores in the air; once all are answered the list is asked again, since others work on it too.
  const live = useRef({ pending: 0, epoch: 0 });
  const settled = () => {
    live.current.pending--;
    if (live.current.pending > 0) return;
    const { epoch } = live.current;
    api.fetchArchived().then(rows => dispatch({ type: "refreshed", epoch, rows }), () => {});
  };

  const restore = (id: number) => {
    if (state.pending.includes(id)) return;
    live.current.pending++;
    live.current.epoch++;
    dispatch({ type: "start", id });
    api.restoreCard(id).then(
      () => { dispatch({ type: "accepted", id }); settled(); },
      e => { dispatch({ type: "declined", id, message: errorMessage(e) }); settled(); },
    );
  };

  const { list } = state;
  return (
    <section aria-label="Archive">
      <div data-testid="archived">
        {list.status === "loading" && <p>loading archive</p>}
        {list.status === "error" && <p className="error">archive error: {list.message}</p>}
        {list.status === "ok" && (
          <ul>
            {list.rows.filter(r => !state.pending.includes(r.id)).map(r => (
              <li key={r.id} className="row">
                <span data-testid="archived-card">#{r.id} {r.title}</span>
                <button type="button" data-testid="restore" onClick={() => restore(r.id)}>Restore</button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {state.error !== null && <p className="error" role="alert">restore error: {state.error}</p>}
    </section>
  );
}
