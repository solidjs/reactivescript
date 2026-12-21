import { useEffect, useReducer, useRef, type CSSProperties } from "react";
import { fetchArchived, restoreCard, type Archived } from "./api";
import { errorMessage } from "./board";

type ArchiveView = {
  status: "loading" | "error" | "ok";
  error: string;
  items: Archived[];
  restoreError: string | null;
};

type ArchiveAction =
  | { type: "loaded"; items: Archived[] }
  | { type: "failed"; message: string }
  | { type: "restore"; id: number }
  | { type: "restore-declined"; item: Archived; index: number; message: string };

const initialView: ArchiveView = { status: "loading", error: "", items: [], restoreError: null };

function archiveReducer(view: ArchiveView, action: ArchiveAction): ArchiveView {
  switch (action.type) {
    case "loaded":
      return { ...view, status: "ok", error: "", items: action.items };
    case "failed":
      return { ...view, status: "error", error: action.message };
    case "restore":
      return { ...view, items: view.items.filter(i => i.id !== action.id), restoreError: null };
    case "restore-declined": {
      if (view.items.some(i => i.id === action.item.id)) return { ...view, restoreError: action.message };
      const at = Math.max(0, Math.min(action.index, view.items.length));
      return {
        ...view,
        items: [...view.items.slice(0, at), action.item, ...view.items.slice(at)],
        restoreError: action.message,
      };
    }
  }
}

export default function ArchivePage() {
  const [view, dispatch] = useReducer(archiveReducer, initialView);
  const opened = useRef(false);

  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    fetchArchived().then(
      items => dispatch({ type: "loaded", items }),
      (e: unknown) => dispatch({ type: "failed", message: errorMessage(e) }),
    );
  }, []);

  function restore(index: number, item: Archived) {
    dispatch({ type: "restore", id: item.id });
    restoreCard(item.id).catch((err: unknown) =>
      dispatch({ type: "restore-declined", item, index, message: errorMessage(err) }),
    );
  }

  return (
    <section style={pageStyle}>
      <section data-testid="archived">
        {view.status === "loading" && <p>loading archive</p>}
        {view.status === "error" && <p>{`archive error: ${view.error}`}</p>}
        {view.status === "ok" && (
          <ul style={listStyle}>
            {view.items.map((item, index) => (
              <li key={item.id} style={rowStyle}>
                <span data-testid="archived-card">{`#${item.id} ${item.title}`}</span>
                <button type="button" data-testid="restore" onClick={() => restore(index, item)}>
                  restore
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {view.restoreError !== null && <p>{`restore error: ${view.restoreError}`}</p>}
    </section>
  );
}

const pageStyle: CSSProperties = { display: "grid", gap: 8 };
const listStyle: CSSProperties = { listStyle: "none", padding: 0, margin: 0 };
const rowStyle: CSSProperties = { display: "flex", gap: 8, alignItems: "center", marginBottom: 6 };
