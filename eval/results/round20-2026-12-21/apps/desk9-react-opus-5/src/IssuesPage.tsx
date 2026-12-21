import { useEffect, useState, useSyncExternalStore } from "react";
import * as api from "./api";
import type { Issue } from "./api";
import { overlayIssues } from "./issueStore";
import type { Based, Filter, IssueStore } from "./issueStore";
import { errorMessage, nextTick } from "./util";
import IssueDetail from "./IssueDetail";
import type { HelpInit } from "./HelpPage";

type ListResult =
  | { load: number; status: "ok"; base: Based<Issue[]> }
  | { load: number; status: "error"; error: string };

export default function IssuesPage({ store, onOpenHelp }: { store: IssueStore; onOpenHelp: (init: HelpInit) => void }) {
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const [user, setUser] = useState("guest");
  const [filter, setFilter] = useState<Filter>("open");
  const [load, setLoad] = useState(0);
  const [result, setResult] = useState<ListResult | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const tick = nextTick();
    api.fetchIssues(filter).then(
      data => {
        if (!live) return;
        setResult({ load, status: "ok", base: { data, tick } });
        if (filter === "open") store.setOpenBase(data, tick);
      },
      (e: unknown) => {
        if (live) setResult({ load, status: "error", error: errorMessage(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [filter, load, store]);

  const switchFilter = (f: Filter) => {
    if (f === filter) return;
    setFilter(f);
    setLoad(n => n + 1);
  };

  const current = result && result.load === load ? result : null;
  const rows = current?.status === "ok" ? overlayIssues(current.base, snap.ops, filter) : null;
  const canAssign = user.trim() !== "";

  const rowAssign = (id: number) => {
    if (!canAssign) return;
    setRowError(null);
    store.assign(id, user).catch((e: unknown) => setRowError(errorMessage(e)));
  };
  const rowClose = (id: number) => {
    setRowError(null);
    store.close(id).catch((e: unknown) => setRowError(errorMessage(e)));
  };

  return (
    <section className="issues">
      <div className="toolbar">
        <label>
          User{" "}
          <input data-testid="user" value={user} onChange={e => setUser(e.target.value)} />
        </label>
        <div className="filters" role="group" aria-label="Filter">
          <button data-testid="filter-open" aria-pressed={filter === "open"} onClick={() => switchFilter("open")}>
            open
          </button>
          <button data-testid="filter-closed" aria-pressed={filter === "closed"} onClick={() => switchFilter("closed")}>
            closed
          </button>
        </div>
      </div>
      {rowError !== null && (
        <p className="error" data-testid="row-error" role="alert">
          row error: {rowError}
        </p>
      )}
      <div className="columns">
        <div data-testid="list" className="list">
          {!current && <p>loading {filter} issues</p>}
          {current?.status === "error" && <p className="error">list error: {current.error}</p>}
          {rows && (
            <ul>
              {rows.map(issue => (
                <li key={issue.id} className={issue.id === selected ? "selected" : undefined}>
                  <span
                    data-testid="issue"
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelected(issue.id)}
                    onKeyDown={e => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelected(issue.id);
                      }
                    }}
                  >
                    #{issue.id} {issue.title} ({issue.assignee ?? "unassigned"})
                  </span>{" "}
                  <button data-testid="row-assign" onClick={() => rowAssign(issue.id)}>
                    assign to {user}
                  </button>
                  {filter === "open" && (
                    <button data-testid="row-close" onClick={() => rowClose(issue.id)}>
                      close
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div data-testid="detail" className="detail">
          {selected === null ? (
            <p>select an issue</p>
          ) : (
            <IssueDetail key={selected} id={selected} user={user} store={store} onOpenHelp={onOpenHelp} />
          )}
        </div>
      </div>
    </section>
  );
}
