import { useEffect, useReducer } from "react";
import * as api from "./api.js";
import type { Archived } from "./api.js";
import { message, nextId } from "./model";

type Restore = { seq: number; id: number; accepted: boolean };
type State = {
  status: "loading" | "error" | "ok";
  error: string;
  rows: Archived[];
  req: number;
  ops: Restore[];
  restoreError: string | null;
};
type Action =
  | { type: "start"; req: number }
  | { type: "loaded"; req: number; rows: Archived[] }
  | { type: "failed"; req: number; error: string }
  | { type: "restore"; op: Restore }
  | { type: "settle"; seq: number; ok: boolean; error?: string };

const initial = (): State => ({ status: "loading", error: "", rows: [], req: 0, ops: [], restoreError: null });

function reducer(s: State, a: Action): State {
  switch (a.type) {
    case "start":
      return { ...s, req: a.req };
    case "loaded":
      if (a.req !== s.req) return s;
      return { ...s, status: "ok", error: "", rows: a.rows };
    case "failed":
      if (a.req !== s.req || s.status === "ok") return s;
      return { ...s, status: "error", error: a.error };
    case "restore":
      return { ...s, ops: [...s.ops, a.op], restoreError: null };
    case "settle": {
      if (!s.ops.some(o => o.seq === a.seq)) return s;
      let ops = a.ok ? s.ops.map(o => (o.seq === a.seq ? { ...o, accepted: true } : o)) : s.ops.filter(o => o.seq !== a.seq);
      let rows = s.rows;
      while (ops.length && ops[0].accepted) {
        const id = ops[0].id;
        rows = rows.filter(r => r.id !== id);
        ops = ops.slice(1);
      }
      return { ...s, ops, rows, restoreError: a.error ?? s.restoreError };
    }
  }
}

export default function Archive() {
  const [state, dispatch] = useReducer(reducer, undefined, initial);

  useEffect(() => {
    let live = true;
    api.fetchArchived().then(
      rows => { if (live) dispatch({ type: "loaded", req: 0, rows }); },
      (e: unknown) => { if (live) dispatch({ type: "failed", req: 0, error: message(e) }); },
    );
    return () => { live = false; };
  }, []);

  const refresh = () => {
    const req = nextId();
    dispatch({ type: "start", req });
    api.fetchArchived().then(
      rows => dispatch({ type: "loaded", req, rows }),
      (e: unknown) => dispatch({ type: "failed", req, error: message(e) }),
    );
  };

  const restore = (id: number) => {
    const op: Restore = { seq: nextId(), id, accepted: false };
    dispatch({ type: "restore", op });
    let p: Promise<unknown>;
    try { p = api.restoreCard(id); } catch (e) { p = Promise.reject(e); }
    p.then(
      () => { dispatch({ type: "settle", seq: op.seq, ok: true }); refresh(); },
      (e: unknown) => { dispatch({ type: "settle", seq: op.seq, ok: false, error: `restore error: ${message(e)}` }); refresh(); },
    );
  };

  const hidden = new Set(state.ops.map(o => o.id));
  const rows = state.rows.filter(r => !hidden.has(r.id));

  return (
    <div className="archive-page">
      <h2>Archive</h2>
      <div data-testid="archived" className="archived">
        {state.status === "loading" && <p className="status">loading archive</p>}
        {state.status === "error" && <p className="status error">{`archive error: ${state.error}`}</p>}
        {state.status === "ok" && (
          <ul>
            {rows.map(r => (
              <li key={r.id}>
                <span data-testid="archived-card">{`#${r.id} ${r.title}`}</span>
                <button type="button" data-testid="restore" onClick={() => restore(r.id)}>restore</button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {state.restoreError !== null && <p className="error" data-testid="restore-error">{state.restoreError}</p>}
    </div>
  );
}
