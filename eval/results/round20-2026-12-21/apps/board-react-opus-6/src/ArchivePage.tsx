import { useEffect, useReducer, useRef, type Dispatch } from "react";
import * as api from "./api";
import type { Archived } from "./api";
import { errorMessage } from "./Board";

type Restore = { key: number; id: number; confirmedSeq: number | null };
type State = {
  status: "loading" | "error" | "ok";
  items: Archived[];
  error: string;
  landed: number;
  reqSeq: number;
  restores: Restore[];
  restoreError: string | null;
};
type Action =
  | { type: "request"; seq: number; background: boolean }
  | { type: "loaded"; seq: number; items: Archived[] }
  | { type: "failed"; seq: number; message: string }
  | { type: "begin"; key: number; id: number }
  | { type: "confirm"; key: number; seq: number }
  | { type: "decline"; key: number; message: string };

const initial = (): State => ({ status: "loading", items: [], error: "", landed: 0, reqSeq: 0, restores: [], restoreError: null });

/** a restore still has to be laid over the list until a fetch asked after its acceptance lands */
const shown = (r: Restore, landed: number) => r.confirmedSeq === null || landed < r.confirmedSeq;

function reducer(s: State, a: Action): State {
  switch (a.type) {
    case "request":
      return a.background && s.status === "ok" ? { ...s, reqSeq: a.seq } : { ...s, status: "loading", items: [], error: "", reqSeq: a.seq };
    case "loaded":
      if (a.seq < s.landed) return s;
      return { ...s, status: "ok", items: a.items, error: "", landed: a.seq, restores: s.restores.filter(r => shown(r, a.seq)) };
    case "failed":
      if (s.status === "ok" || a.seq < s.reqSeq) return s;
      return { ...s, status: "error", items: [], error: a.message };
    case "begin":
      return { ...s, restores: [...s.restores, { key: a.key, id: a.id, confirmedSeq: null }], restoreError: null };
    case "confirm":
      return { ...s, restores: s.restores.map(r => (r.key === a.key ? { ...r, confirmedSeq: a.seq } : r)) };
    case "decline":
      return { ...s, restores: s.restores.filter(r => r.key !== a.key), restoreError: `restore error: ${a.message}` };
  }
}

function request(dispatch: Dispatch<Action>, seq: number) {
  api.fetchArchived().then(
    items => dispatch({ type: "loaded", seq, items }),
    (e: unknown) => dispatch({ type: "failed", seq, message: errorMessage(e) }),
  );
}

type Controller = { seq: number; key: number; writes: number; alive: boolean; started: boolean };

export function ArchivePage() {
  const [state, dispatch] = useReducer(reducer, undefined, initial);
  const ctlRef = useRef<Controller | null>(null);
  const ctl = (): Controller => (ctlRef.current ??= { seq: 0, key: 0, writes: 0, alive: false, started: false });

  useEffect(() => {
    const c = ctl();
    c.alive = true;
    if (!c.started) {
      c.started = true;
      request(dispatch, ++c.seq);
    }
    return () => {
      c.alive = false;
    };
  }, []);

  const load = (background: boolean) => {
    const seq = ++ctl().seq;
    dispatch({ type: "request", seq, background });
    request(dispatch, seq);
  };

  const restore = (id: number) => {
    const c = ctl();
    const key = ++c.key;
    c.writes++;
    dispatch({ type: "begin", key, id });
    api
      .restoreCard(id)
      .then(
        () => dispatch({ type: "confirm", key, seq: ++ctl().seq }),
        (e: unknown) => dispatch({ type: "decline", key, message: errorMessage(e) }),
      )
      .then(() => {
        const c2 = ctl();
        c2.writes--;
        // re-ask the list once none of our restores is in the air
        if (c2.writes === 0 && c2.alive) load(true);
      });
  };

  const hidden = new Set(state.restores.filter(r => shown(r, state.landed)).map(r => r.id));
  const rows = state.items.filter(item => !hidden.has(item.id));

  return (
    <main className="archive-page">
      <h2>Archive</h2>
      {state.restoreError && <p className="error" role="alert">{state.restoreError}</p>}
      <div data-testid="archived">
        {state.status === "loading" && <p>loading archive</p>}
        {state.status === "error" && (
          <p className="error" role="alert">
            <span>archive error: {state.error}</span>{" "}
            <button type="button" data-testid="retry-archive" onClick={() => load(false)}>
              retry
            </button>
          </p>
        )}
        {state.status === "ok" && (
          <ul className="cards">
            {rows.map(item => (
              <li key={item.id}>
                <span data-testid="archived-card">
                  #{item.id} {item.title}
                </span>
                <button type="button" data-testid="restore" onClick={() => restore(item.id)}>
                  restore
                </button>
              </li>
            ))}
            {rows.length === 0 && <li>nothing archived</li>}
          </ul>
        )}
      </div>
    </main>
  );
}
