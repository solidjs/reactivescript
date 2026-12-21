import { useCallback, useEffect, useReducer, useRef } from "react";
import { fetchArchived, restoreCard, type Archived } from "./api";
import { messageOf } from "./errors";

type State = {
  status: "loading" | "error" | "ok";
  items: Archived[];
  error: string;
  restoring: number[];
  restoreError: string | null;
};

type Action =
  | { type: "loading" }
  | { type: "loaded"; items: Archived[] }
  | { type: "refreshed"; items: Archived[] }
  | { type: "failed"; error: string }
  | { type: "restoreStart"; id: number }
  | { type: "restoreOk"; id: number }
  | { type: "restoreFail"; id: number; error: string };

const initial: State = { status: "loading", items: [], error: "", restoring: [], restoreError: null };

function reducer(s: State, a: Action): State {
  switch (a.type) {
    case "loading":
      return { ...s, status: "loading", error: "" };
    case "loaded":
      return { ...s, status: "ok", items: a.items, error: "" };
    case "refreshed":
      return s.status === "ok" ? { ...s, items: a.items } : s;
    case "failed":
      return { ...s, status: "error", error: a.error };
    case "restoreStart":
      return { ...s, restoring: [...s.restoring, a.id], restoreError: null };
    case "restoreOk":
      return {
        ...s,
        restoring: s.restoring.filter(x => x !== a.id),
        items: s.items.filter(x => x.id !== a.id),
      };
    case "restoreFail":
      return { ...s, restoring: s.restoring.filter(x => x !== a.id), restoreError: a.error };
  }
}

export default function ArchivePage() {
  const [state, dispatch] = useReducer(reducer, initial);
  const gen = useRef(0);

  const load = useCallback(() => {
    const my = ++gen.current;
    fetchArchived().then(
      items => { if (gen.current === my) dispatch({ type: "loaded", items }); },
      (err: unknown) => { if (gen.current === my) dispatch({ type: "failed", error: messageOf(err) }); },
    );
  }, []);

  const mounted = useRef(false);
  useEffect(() => {
    const ref = gen;
    mounted.current = true;
    load();
    return () => { mounted.current = false; ref.current++; };
  }, [load]);

  const stateRef = useRef(state);
  useEffect(() => { stateRef.current = state; });
  const outstanding = useRef(0);
  const acceptSeq = useRef(0);
  const dirty = useRef(false);

  // After a declined restore, ask the shared server again (quietly) once no restore is still out.
  const resync = () => {
    if (!mounted.current || outstanding.current > 0 || !dirty.current) return;
    dirty.current = false;
    if (stateRef.current.status !== "ok") return;
    const my = ++gen.current;
    const seq = acceptSeq.current;
    fetchArchived().then(
      items => {
        if (gen.current !== my) return;
        if (acceptSeq.current !== seq) { dirty.current = true; resync(); return; }
        dispatch({ type: "refreshed", items });
      },
      () => { /* keep what is shown */ },
    );
  };

  const retry = () => {
    dispatch({ type: "loading" });
    load();
  };

  const restore = (id: number) => {
    if (state.restoring.includes(id)) return;
    dispatch({ type: "restoreStart", id });
    outstanding.current++;
    restoreCard(id).then(
      () => {
        outstanding.current--;
        acceptSeq.current++;
        dispatch({ type: "restoreOk", id });
        resync();
      },
      (err: unknown) => {
        outstanding.current--;
        dispatch({ type: "restoreFail", id, error: messageOf(err) });
        dirty.current = true;
        resync();
      },
    );
  };

  const shown = state.items.filter(x => !state.restoring.includes(x.id));

  return (
    <section className="archive-page">
      <h2>Archive</h2>
      {state.restoreError !== null && (
        <p className="error" data-testid="restore-error" role="alert">restore error: {state.restoreError}</p>
      )}
      <div data-testid="archived">
        {state.status === "loading" && <p>loading archive</p>}
        {state.status === "error" && (
          <p className="error">
            archive error: {state.error}{" "}
            <button type="button" data-testid="retry-archive" onClick={retry}>retry</button>
          </p>
        )}
        {state.status === "ok" && (
          <ul>
            {shown.map(c => (
              <li key={c.id}>
                <span data-testid="archived-card">#{c.id} {c.title}</span>{" "}
                <button type="button" data-testid="restore" onClick={() => restore(c.id)}>restore</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
